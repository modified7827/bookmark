#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Bookmark Organizer 桥接客户端（零依赖，仅标准库）
# 用法见 SKILL.md；令牌存于 bridge/.bridge-token

import json
import urllib.parse
import urllib.request


class BookmarkBridge:
    def __init__(self, port: int = 24680, token: str = ""):
        self.base = f"http://127.0.0.1:{port}"
        self.token = token
        # 显式禁用代理：回环请求必须直连，系统/环境变量代理会把 localhost 劫持成 502
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def _req(self, method: str, path: str, body=None, params=None):
        url = self.base + path
        if params:
            url += "?" + urllib.parse.urlencode(params)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("X-Bridge-Token", self.token)
        req.add_header("Content-Type", "application/json")
        with self._opener.open(req, timeout=35) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def health(self):
        req = urllib.request.Request(self.base + "/health")
        with self._opener.open(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def list_all(self):
        return self._req("GET", "/api/bookmarks")

    def search(self, q: str):
        return self._req("GET", "/api/search", params={"q": q})

    def create(self, url: str, title: str = "", folder_path: str = ""):
        return self._req("POST", "/api/bookmarks", {"url": url, "title": title, "folderPath": folder_path})

    def update(self, bid: str, title: str = None, url: str = None):
        args = {}
        if title is not None:
            args["title"] = title
        if url is not None:
            args["url"] = url
        return self._req("PATCH", f"/api/bookmarks/{bid}", args)

    def move(self, bid: str, folder_path: str):
        return self._req("POST", "/api/bookmarks/move", {"id": bid, "folderPath": folder_path})

    def create_folder(self, folder_path: str):
        return self._req("POST", "/api/folders", {"folderPath": folder_path})

    def delete(self, bid: str):
        # 删除 = 进回收站，可恢复，非永久删除
        return self._req("DELETE", f"/api/bookmarks/{bid}")

    def bin_list(self):
        return self._req("GET", "/api/recyclebin")

    def bin_restore(self, bin_ids):
        return self._req("POST", "/api/recyclebin/restore", {"binIds": bin_ids})

    def bin_purge(self, bin_ids):
        # 彻底清除，不可恢复——调用前必须得到用户明确确认
        return self._req("DELETE", "/api/recyclebin", {"binIds": bin_ids})

    def batch(self, ops):
        # 批量操作：ops = [{"op":"move","id":..., "folderPath":...}, {"op":"create","url":...}, ...]
        # 返回 {"ok":true,"data":[{"index":0,"ok":true,...},...]} ——逐条成败，失败项按 index 重试
        return self._req("POST", "/api/batch", {"ops": ops})
