/* nlp.js —— 文本分析（P3）：中文分词 / 词频 / TF-IDF / 文本聚类 / 情感。
 * 分词复用 Segmentit（离线内嵌词典），迁移自参考词云工程，并新增 TF-IDF、k-means 聚类、情感打分。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  // 默认停用词（与参考工程一致，一行一词）
  var DEFAULT_STOP = "的\n了\n着\n过\n和\n与\n及\n或\n是\n在\n有\n为\n以\n对\n从\n到\n向\n于\n由\n把\n被\n让\n使\n给\n并\n而\n且\n但\n却\n则\n就\n都\n也\n又\n还\n很\n更\n最\n太\n不\n没\n无\n未\n若\n如\n因\n故\n所以\n因此\n然后\n之后\n之前\n目前\n现在\n今天\n昨天\n明天\n今年\n去年\n近日\n日前\n届时\n当时\n同时\n另外\n此外\n其中\n之一\n一个\n一些\n一项\n一次\n一种\n各类\n各个\n该\n此\n这\n那\n这些\n那些\n其\n之\n我\n我们\n你\n你们\n他\n她\n它\n他们\n自己\n大家\n并\n等\n等等\n表示\n指出\n称\n说\n认为\n强调\n透露\n获悉\n显示\n据悉\n据了解\n记者\n本报\n本报讯\n新华社\n中新社\n中新网\n人民网\n央视网\n编辑\n责编\n来源\n原标题\n日电\n电\n讯\n消息\n报道\n新闻\n有关\n相关\n方面\n情况\n问题\n工作\n进行\n开展\n实施\n通过\n上述\n如下\n分别\n一直\n已经\n将\n会\n能\n可\n要\n应\n需\n必须\n可以\n可能\n能够\n不得\n不能\n没有\n增加\n增长\n下降\n达到\n超过\n约\n近\n共\n全\n多\n少\n大\n小\n新\n旧\n主要\n重要\n一般\n特别\n尤其\n上\n下\n中\n内\n外\n时\n后\n前\n里\n间\n年\n月\n日\n点\n个\n位\n名\n家\n次\n条\n项\n部\n台\n元\n万\n亿\n一是\n二是\n三是\n一方面\n另一方面\n与此同时\n值得注意的是\n总体\n整体\n进一步\n不断\n积极\n持续\n有效\n全面\n深入\n大力\n加快\n推动\n加强\n完善\n提升\n促进\n支持\n围绕\n针对\n根据\n按照\n作为\n以及\n其中";

  // 词性黑名单（虚词/标点/数词等，Segmentit 词性码）
  var BAD_POS = new Set([2048, 8192, 268435456, 262144, 65536, 134217728, 131072, 2097152, 512, 1024, 524288, 67108864, 4, 2, 16, 1, 33554432, 16384]);

  // 简单情感词典（结果标注为「粗略结果」）
  var POS_WORDS = ["增长", "提高", "提升", "突破", "成功", "利好", "创新", "加速", "领先", "优秀", "扩大", "盈利", "向好", "稳定", "跃升", "新高", "强劲", "复苏", "繁荣", "进步", "完善", "优化", "增强", "促进", "支持", "改善", "增收", "夺冠", "增长", "回暖"];
  var NEG_WORDS = ["下降", "减少", "亏损", "风险", "失败", "困难", "萎缩", "恶化", "下滑", "危机", "下跌", "暴跌", "衰退", "疲软", "低迷", "停滞", "倒退", "隐患", "违约", "逾期", "处罚", "质疑", "争议", "落后", "事故", "裁员", "暴雷", "造假"];

  function parseStopWords(text) {
    var s = new Set();
    String(text || "").split(/[\n,，、;；\s]+/).forEach(function (w) { w = w.trim(); if (w) s.add(w); });
    return s;
  }

  var _seg = null, _segKey = "";
  function buildSegment(userDict) {
    var s = Segmentit.useDefault(new Segmentit.Segment());
    var d = userDict || [];
    if (d.length) {
      try { s.loadDict(d.map(function (w) { return w + "|1000|n"; }).join("\n")); }
      catch (e) { console.warn("自定义词典加载失败", e); }
    }
    return s;
  }
  function getSegment(userDict) {
    var key = (userDict || []).join("\u0001");
    if (!_seg || key !== _segKey) { _seg = buildSegment(userDict); _segKey = key; }
    return _seg;
  }

  /** 分词 + 词性过滤 + 停用词过滤，返回 [{w, p}] */
  function tokenize(text, opts) {
    opts = opts || {};
    var seg = getSegment(opts.userDict);
    var stops = opts.stopWords || new Set();
    var usePos = opts.usePos !== false;
    var raw;
    try { raw = seg.doSegment(String(text || "").replace(/\s+/g, " "), { stripPunctuation: true }); }
    catch (e) { return []; }
    var tokens = [];
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i];
      var w = (t.w || "").trim();
      if (!w) continue;
      if (usePos && BAD_POS.has(t.p)) continue;
      if (!/[一-龥a-zA-Z]/.test(w)) continue;
      if (stops.has(w)) continue;
      tokens.push({ w: w, p: t.p });
    }
    return tokens;
  }

  /** 词频统计，降序 */
  function frequency(tokens) {
    var freq = new Map();
    tokens.forEach(function (t) { freq.set(t.w, (freq.get(t.w) || 0) + 1); });
    return Array.from(freq.entries()).map(function (e) {
      return { word: e[0], count: e[1] };
    }).sort(function (a, b) { return b.count - a.count || b.word.length - a.word.length; });
  }

  /** TF-IDF：docs = 分词结果数组，返回每个 doc 的关键词 [{term, weight, tf, df}] */
  function tfidf(docs) {
    var N = docs.length;
    var df = {};
    docs.forEach(function (doc) {
      var seen = {};
      doc.forEach(function (t) {
        if (!seen[t.w]) { seen[t.w] = true; df[t.w] = (df[t.w] || 0) + 1; }
      });
    });
    return docs.map(function (doc) {
      var tf = {};
      doc.forEach(function (t) { tf[t.w] = (tf[t.w] || 0) + 1; });
      return Object.keys(tf).map(function (w) {
        var idf = Math.log((N + 1) / (df[w] + 1)) + 1;
        return { term: w, weight: tf[w] * idf, tf: tf[w], df: df[w] };
      }).sort(function (a, b) { return b.weight - a.weight; });
    });
  }

  function splitSentences(text) {
    return String(text || "").split(/[。！？!?；;\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function aggregateKeywords(tfs) {
    var agg = {};
    tfs.forEach(function (doc) { doc.forEach(function (t) { agg[t.term] = (agg[t.term] || 0) + t.weight; }); });
    return Object.keys(agg).map(function (w) { return { term: w, weight: agg[w] }; }).sort(function (a, b) { return b.weight - a.weight; });
  }

  /** 单篇文本分析：分词 + 词频 + 关键词（句级 TF-IDF）+ 情感 */
  function analyzeText(text, opts) {
    var tokens = tokenize(text, opts);
    var freq = frequency(tokens);
    var sentences = splitSentences(text);
    var sentenceTokens = sentences.map(function (s) { return tokenize(s, opts); }).filter(function (t) { return t.length; });
    var keywords;
    if (sentenceTokens.length >= 2) {
      keywords = aggregateKeywords(tfidf(sentenceTokens));
    } else {
      keywords = freq.map(function (f) { return { term: f.word, weight: f.count }; });
    }
    return {
      tokens: tokens,
      freq: freq,
      keywords: keywords,
      sentiment: sentiment(text),
      chars: String(text || "").length,
      tokenCount: tokens.length,
      sentenceCount: sentenceTokens.length,
    };
  }

  // ---------- 聚类（多篇文本 → 主题簇） ----------
  function buildVocab(tfs, maxTerms) {
    var count = {};
    tfs.forEach(function (doc) {
      doc.slice(0, 50).forEach(function (t) { count[t.term] = (count[t.term] || 0) + 1; });
    });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a]; }).slice(0, maxTerms || 300);
  }
  function toVector(docTerms, vocab) {
    var map = {};
    docTerms.forEach(function (t) { map[t.term] = t.weight; });
    return vocab.map(function (w) { return map[w] || 0; });
  }
  function norm(v) {
    var s = 0;
    for (var i = 0; i < v.length; i++) s += v[i] * v[i];
    s = Math.sqrt(s) || 1;
    return v.map(function (x) { return x / s; });
  }
  function cosine(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

  function kmeans(vectors, k) {
    var n = vectors.length;
    if (k > n) k = n;
    if (k <= 0) k = 1;
    var cents = [];
    for (var i = 0; i < k; i++) cents.push(vectors[Math.floor(i * n / k)]);
    var labels = new Array(n);
    for (var iter = 0; iter < 15; iter++) {
      for (var j = 0; j < n; j++) {
        var best = -1, bestC = -Infinity;
        for (var c = 0; c < k; c++) { var s = cosine(vectors[j], cents[c]); if (s > bestC) { bestC = s; best = c; } }
        labels[j] = best;
      }
      var sums = cents.map(function () { return new Array(vectors[0].length).fill(0); });
      var counts = new Array(k).fill(0);
      for (var j2 = 0; j2 < n; j2++) {
        var l = labels[j2]; counts[l]++;
        for (var d = 0; d < vectors[j2].length; d++) sums[l][d] += vectors[j2][d];
      }
      for (var c2 = 0; c2 < k; c2++) {
        if (counts[c2] > 0) cents[c2] = norm(sums[c2].map(function (x) { return x / counts[c2]; }));
      }
    }
    return labels;
  }

  /** 多篇文本聚类：返回 { labels, clusters:[{id,members,terms}], keywords } */
  function clusterTexts(texts, opts) {
    opts = opts || {};
    var docs = texts.map(function (t) { return tokenize(t, opts); });
    if (docs.length < 2) return { labels: docs.length ? [0] : [], clusters: [], keywords: [] };
    var k = opts.k || Math.min(3, docs.length);
    var tfs = tfidf(docs);
    var vocab = buildVocab(tfs);
    var vectors = tfs.map(function (d) { return norm(toVector(d, vocab)); });
    var labels = kmeans(vectors, k);
    var clusters = [];
    for (var c = 0; c < k; c++) {
      var members = [];
      for (var i = 0; i < labels.length; i++) if (labels[i] === c) members.push(i);
      var agg = {};
      members.forEach(function (m) { tfs[m].forEach(function (t) { agg[t.term] = (agg[t.term] || 0) + t.weight; }); });
      var top = Object.keys(agg).sort(function (a, b) { return agg[b] - agg[a]; }).slice(0, 6);
      clusters.push({ id: c, members: members, terms: top });
    }
    return { labels: labels, clusters: clusters, keywords: tfs };
  }

  /** 简单情感打分：正负词典计数，返回 { score, label, positive, negative }（粗略） */
  function sentiment(text) {
    var s = String(text || "");
    var pos = 0, neg = 0;
    POS_WORDS.forEach(function (w) { if (s.indexOf(w) >= 0) pos++; });
    NEG_WORDS.forEach(function (w) { if (s.indexOf(w) >= 0) neg++; });
    var score = pos - neg;
    return { score: score, label: score > 0 ? "positive" : score < 0 ? "negative" : "neutral", positive: pos, negative: neg };
  }

  Viz.nlp = {
    DEFAULT_STOP: DEFAULT_STOP,
    BAD_POS: BAD_POS,
    parseStopWords: parseStopWords,
    buildSegment: buildSegment,
    tokenize: tokenize,
    frequency: frequency,
    tfidf: tfidf,
    analyzeText: analyzeText,
    clusterTexts: clusterTexts,
    sentiment: sentiment,
    SENTIMENT_LABELS: { positive: "正面", negative: "负面", neutral: "中性" },
  };
})(typeof self !== "undefined" ? self : globalThis);
