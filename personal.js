/* personal.js —— IndexedDB 埋点（P1 起只写不消费）。
 * 契约：库名 viz-prefs（带版本号做 schema 迁移），事件结构 { ts, features, action, choice }。
 * 原始 Dataset 默认只存内存，这里只记录用户操作（含特征），不存原始数据快照。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var DB_NAME = "viz-prefs";
  var DB_VERSION = 1;
  var STORE = "prefEvents";
  var _dbPromise = null;

  function openDb() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB 不可用"));
        return;
      }
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var s = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
          s.createIndex("ts", "ts", { unique: false });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return _dbPromise;
  }

  /**
   * 埋点（只写，不消费）。event = { features, action, choice }。
   * IndexedDB 不可用时静默降级为 console.warn，不打断主流程。
   */
  function logEvent(event) {
    event = event || {};
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put({
          ts: Date.now(),
          features: event.features || {},
          action: event.action || "unknown",
          choice: event.choice != null ? event.choice : "",
        });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function (e) {
      console.warn("埋点写入失败（不影响使用）", e);
    });
  }

  /** 读取已埋事件数量（供核验用，也是 P5 偏好面板的前置能力） */
  function countEvents() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly");
        var req = tx.objectStore(STORE).count();
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }).catch(function () { return 0; });
  }

  /** 读取全部埋点事件（P5 训练分类器用） */
  function listEvents() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly");
        var req = tx.objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    }).catch(function () { return []; });
  }

  /** 清空全部埋点（重置学习） */
  function clearEvents() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).clear();
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function (e) { console.warn("清空失败", e); });
  }

  Viz.personal = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    logEvent: logEvent,
    countEvents: countEvents,
    listEvents: listEvents,
    clearEvents: clearEvents,
  };
})(typeof self !== "undefined" ? self : globalThis);
