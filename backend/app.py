# -*- coding: utf-8 -*-
"""app.py —— 小白可视化后端（P4）：本机 Flask 服务。

职责：托管前端 + 随机端口/随机 token + /health + /crawl（爬虫采集）。
安全边界：只监听 127.0.0.1、随机 token（前端 sessionStorage 带 X-Viz-Token 头）、
/crawl 校验 URL（禁 file/localhost/内网/云元数据）、限页数、限并发。
清洗/列类型推断/分析/可视化全部在前端，后端不重复实现。
"""
import os
import sys
import json
import time
import socket
import secrets
import threading
import ipaddress
from urllib.parse import urlparse

from flask import Flask, request, jsonify

# 让控制台正确显示中文（配合 start.bat 的 chcp 65001）
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

from crawler import crawler
from dataset import crawl_to_dataset


def get_frontend_dir():
    """定位前端目录：PyInstaller 打包后从 _MEIPASS 取，开发时取 ../frontend。"""
    if getattr(sys, "frozen", False):
        base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(sys.executable)))
        return os.path.join(base, "frontend")
    return os.path.normpath(os.path.join(BASE_DIR, "..", "frontend"))


FRONTEND_DIR = get_frontend_dir()

VERSION = "0.3.0"
MAX_PAGES = 10            # 最多翻几页
MAX_CONCURRENT = 2        # 并发爬取上限
TOKEN = secrets.token_urlsafe(32)

_crawl_sem = threading.Semaphore(MAX_CONCURRENT)

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")
app.config["JSON_AS_ASCII"] = False


# ---------- 端口 / 安全 ----------

def pick_port(preferred=8765):
    """从 preferred 起找第一个空闲端口，占用则顺延。"""
    for port in range(preferred, preferred + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return preferred


def _is_blocked_ip(ip):
    return (ip.is_private or ip.is_loopback or ip.is_link_local
            or ip.is_reserved or ip.is_unspecified or ip.is_multicast)


def validate_url(url):
    """校验 URL，命中安全黑名单抛 ValueError。返回规范化的 URL 字符串。"""
    if not url or not isinstance(url, str):
        raise ValueError("INVALID_URL")
    u = urlparse(url.strip())
    if u.scheme not in ("http", "https"):
        raise ValueError("INVALID_URL")
    host = (u.hostname or "").lower()
    if not host:
        raise ValueError("INVALID_URL")
    if host in ("localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"):
        raise ValueError("INVALID_URL")
    try:
        ip = ipaddress.ip_address(host)
        if _is_blocked_ip(ip):
            raise ValueError("INVALID_URL")
    except ValueError:
        # 域名：解析后逐 IP 校验（防 DNS 指向内网）
        try:
            infos = socket.getaddrinfo(host, None)
            if not infos:
                raise ValueError("INVALID_URL")
            for info in infos:
                ip = ipaddress.ip_address(info[4][0])
                if _is_blocked_ip(ip):
                    raise ValueError("INVALID_URL")
        except (socket.gaierror, OSError, UnicodeError):
            raise ValueError("INVALID_URL")
    return u.geturl()


def _err(code, message, detail=None):
    body = {"code": code, "message": message}
    if detail is not None:
        body["detail"] = detail
    return jsonify(body), 400


def _check_token():
    if request.headers.get("X-Viz-Token", "") != TOKEN:
        return _err("UNAUTHORIZED", "本地服务校验失败，请重新用 start.bat 启动")
    return None


# ---------- 路由 ----------

@app.route("/")
def index():
    config = {
        "token": TOKEN,
        "version": VERSION,
        "capabilities": {"crawl": True, "selenium": False},
    }
    html_path = os.path.join(FRONTEND_DIR, "index.html")
    with open(html_path, encoding="utf-8") as f:
        html = f.read()
    inject = "<script>window.__VIZ_CONFIG__ = " + json.dumps(config, ensure_ascii=False) + ";</script>"
    if "<head>" in html:
        html = html.replace("<head>", "<head>" + inject, 1)
    else:
        html = inject + html
    return html


@app.route("/api/health")
def health():
    return jsonify({
        "ok": True,
        "version": VERSION,
        "capabilities": {"crawl": True, "selenium": False},
    })


@app.route("/api/crawl", methods=["POST"])
def crawl():
    err = _check_token()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    url = data.get("url", "")
    options = data.get("options") or {}

    try:
        url = validate_url(url)
    except ValueError:
        return _err("INVALID_URL", "这个地址不支持抓取，请换一个公开网页", url)

    keyword = options.get("keyword") or None
    try:
        pages = int(options.get("pages") or 1)
    except (TypeError, ValueError):
        pages = 1
    pages = max(1, min(pages, MAX_PAGES))
    dynamic = bool(options.get("dynamic"))

    if not _crawl_sem.acquire(blocking=False):
        return _err("CRAWL_FAILED", "同时抓取的任务太多，请稍后再试")

    try:
        result = crawler.crawl(url, keyword=keyword, pages=pages, use_browser=dynamic)
    except Exception as e:  # noqa: BLE001 —— 统一转中文错误
        return _err("CRAWL_FAILED", "抓取失败，请检查网址和网络", str(e))
    finally:
        _crawl_sem.release()

    dataset = crawl_to_dataset(result)
    return jsonify({"dataset": dataset})


# ---------- 启动 ----------

if __name__ == "__main__":
    import multiprocessing
    multiprocessing.freeze_support()
    port = pick_port()
    print("=" * 44)
    print("  小白可视化后端已启动")
    print("  地址: http://127.0.0.1:%d/" % port)
    print("  提示: 关闭本窗口即停止服务；按 Ctrl+C 退出")
    print("=" * 44)

    def _open_browser():
        time.sleep(0.8)
        try:
            import webbrowser
            webbrowser.open("http://127.0.0.1:%d/" % port)
        except Exception:
            pass

    threading.Thread(target=_open_browser, daemon=True).start()
    app.run(host="127.0.0.1", port=port, threaded=True, debug=False)
