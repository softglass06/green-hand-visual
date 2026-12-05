# -*- coding: utf-8 -*-
"""test_backend.py —— P4 后端单元测试（Flask test client + mock 爬虫，不依赖外网）。
用法：python test/test_backend.py
"""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))

import app as appmod          # noqa: E402
from dataset import crawl_to_dataset  # noqa: E402


class TestValidateUrl(unittest.TestCase):
    def test_blocks_blocked_urls(self):
        blocked = [
            "http://127.0.0.1", "http://localhost", "http://192.168.1.1",
            "http://10.0.0.1", "http://172.16.0.1", "http://169.254.169.254",
            "file:///etc/passwd", "ftp://example.com", "", "not a url",
        ]
        for u in blocked:
            with self.assertRaises(ValueError, msg="应拦截: %s" % u):
                appmod.validate_url(u)

    def test_public_ip_ok(self):
        # 字面公网 IP 不需要 DNS 解析
        self.assertTrue(appmod.validate_url("http://8.8.8.8/path?q=1").startswith("http"))

    @mock.patch("socket.getaddrinfo")
    def test_domain_resolving_to_private_blocked(self, gai):
        gai.return_value = [(2, 1, 6, "", ("192.168.1.5", 0))]
        with self.assertRaises(ValueError):
            appmod.validate_url("http://evil.example.com")

    @mock.patch("socket.getaddrinfo")
    def test_domain_resolving_to_public_ok(self, gai):
        gai.return_value = [(2, 1, 6, "", ("8.8.8.8", 0))]
        self.assertTrue(appmod.validate_url("http://example.com"))


class TestDataset(unittest.TestCase):
    def test_table_dataset(self):
        result = {
            "网址": "http://x", "标题": "榜单", "网页类型": "表格型",
            "表格": [{"序号": 1, "表头": ["城市", "人口"], "行": [["北京", "2184"], ["上海", "2487"]]}],
            "正文": [], "列表": [], "图片": [], "爬取页数": 1,
        }
        ds = crawl_to_dataset(result)
        self.assertEqual(ds["kind"], "table")
        self.assertEqual(ds["source"], "crawl")
        self.assertEqual([c["name"] for c in ds["columns"]], ["城市", "人口"])
        self.assertEqual(ds["rows"][0]["c0"], "北京")

    def test_text_dataset(self):
        result = {
            "网址": "http://x", "标题": "新闻", "网页类型": "文章/新闻型",
            "表格": [], "正文": ["第一段", "第二段"], "列表": [], "图片": [], "爬取页数": 1,
        }
        ds = crawl_to_dataset(result)
        self.assertEqual(ds["kind"], "text")
        self.assertIn("第一段", ds["text"])

    def test_no_header_uses_first_row(self):
        result = {
            "网址": "http://x", "标题": "t", "表格": [{"序号": 1, "表头": [], "行": [["A", "B"], ["1", "2"]]}],
            "正文": [], "列表": [], "图片": [], "爬取页数": 1,
        }
        ds = crawl_to_dataset(result)
        self.assertEqual([c["name"] for c in ds["columns"]], ["A", "B"])
        self.assertEqual(len(ds["rows"]), 1)


class TestApi(unittest.TestCase):
    def setUp(self):
        appmod.app.config["TESTING"] = True
        self.client = appmod.app.test_client()
        self.h = {"X-Viz-Token": appmod.TOKEN}

    def test_health(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertTrue(body["ok"])
        self.assertTrue(body["capabilities"]["crawl"])

    def test_index_injects_config(self):
        r = self.client.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("__VIZ_CONFIG__", r.get_data(as_text=True))
        self.assertIn(appmod.TOKEN, r.get_data(as_text=True))

    def test_crawl_requires_token(self):
        r = self.client.post("/api/crawl", json={"url": "http://8.8.8.8"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.get_json()["code"], "UNAUTHORIZED")

    def test_crawl_invalid_url(self):
        r = self.client.post("/api/crawl", json={"url": "http://127.0.0.1"}, headers=self.h)
        self.assertEqual(r.get_json()["code"], "INVALID_URL")

    @mock.patch.object(appmod.crawler, "crawl")
    def test_crawl_valid_table(self, mock_crawl):
        mock_crawl.return_value = {
            "网址": "http://8.8.8.8", "标题": "榜单", "网页类型": "表格型",
            "表格": [{"序号": 1, "表头": ["城市", "人口"], "行": [["北京", "2184"], ["上海", "2487"]]}],
            "正文": [], "列表": [], "图片": [], "爬取页数": 1,
        }
        r = self.client.post("/api/crawl", json={"url": "http://8.8.8.8", "options": {"pages": 1}}, headers=self.h)
        self.assertEqual(r.status_code, 200)
        ds = r.get_json()["dataset"]
        self.assertEqual(ds["kind"], "table")
        self.assertEqual(ds["columns"][0]["name"], "城市")
        mock_crawl.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
