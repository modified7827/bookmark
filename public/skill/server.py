#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Bookmark Organizer AI 桥接服务（零依赖，仅标准库）
# 架构：AI --HTTP--> 本服务(127.0.0.1) <--长轮询HTTP-- 浏览器扩展
# 扩展无法监听端口，只能外连；AI 请求在此排队，扩展轮询取走并回传结果。
#
# 启动：python bridge/server.py [--port 24680]
# 首次启动自动生成配对令牌，写入同目录 .bridge-token 并打印。
# 把令牌粘贴到扩展「设置 → AI 接口服务」即完成配对；AI 侧读该文件取令牌。

import argparse
import base64
import io
import json
import os
import queue
import secrets
import threading
import time
import urllib.parse
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULT_PORT = 24680
TOKEN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".bridge-token")
SKILL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skill")
POLL_TIMEOUT = 25      # 扩展长轮询单次挂起秒数
CMD_TIMEOUT = 30       # AI 请求等待扩展执行的超时秒数


def load_or_create_token() -> str:
    # 令牌持久化：首次生成后复用，重启不变，配对一次即可
    if os.path.exists(TOKEN_FILE):
        return open(TOKEN_FILE, encoding="utf-8").read().strip()
    token = secrets.token_urlsafe(24)
    with open(TOKEN_FILE, "w", encoding="utf-8") as f:
        f.write(token)
    return token


def build_skill_zip() -> bytes:
    # skill.zip 全自足：SKILL.md 协议文档 + 客户端实现 + server.py 本体
    # AI 解包后连桥接都能自己拉起（python server.py），不依赖扩展仓库
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name in sorted(os.listdir(SKILL_DIR)):
            p = os.path.join(SKILL_DIR, name)
            if os.path.isfile(p):
                z.write(p, arcname=name)
        z.write(os.path.abspath(__file__), arcname="server.py")
    return buf.getvalue()


class Bridge:
    def __init__(self, token: str):
        self.token = token
        self.cmd_queue: "queue.Queue[dict]" = queue.Queue()
        self.results: dict[str, dict] = {}
        self.results_cond = threading.Condition()
        self.ext_connected_at = 0.0  # 扩展最近一次轮询时间，用于健康提示

    def authed(self, handler) -> bool:
        return handler.headers.get("X-Bridge-Token", "") == self.token

    def dispatch(self, cmd: dict) -> dict:
        # AI 请求 → 入队 → 等扩展执行结果
        cmd_id = secrets.token_hex(8)
        cmd["id"] = cmd_id
        self.cmd_queue.put(cmd)
        with self.results_cond:
            ok = self.results_cond.wait_for(lambda: cmd_id in self.results, timeout=CMD_TIMEOUT)
            if not ok:
                return {"ok": False, "error": "timeout", "detail": "extension did not respond in 30s (service off or browser closed?)"}
            return self.results.pop(cmd_id)


BRIDGE: Bridge = None  # noqa: 全局单例由 main 注入


class Handler(BaseHTTPRequestHandler):
    server_version = "BookmarkBridge/1.0"

    def log_message(self, fmt, *args):
        # 只记扩展通道与鉴权失败，便于排查连通性；AI 正常请求不刷屏
        line = fmt % args
        if "/ext/" in line or "401" in line:
            import sys
            sys.stderr.write("[bridge] " + line + chr(10))

    # ---------- 工具 ----------
    def _json(self, code: int, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        n = int(self.headers.get("Content-Length", 0) or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def _deny(self):
        self._json(401, {"ok": False, "error": "unauthorized", "detail": "missing or wrong X-Bridge-Token"})

    # ---------- 路由 ----------
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/skill.zip":
            data = build_skill_zip()
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", 'attachment; filename="skill.zip"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/health":
            age = round(time.time() - BRIDGE.ext_connected_at, 1) if BRIDGE.ext_connected_at else None
            self._json(200, {"ok": True, "extension": "online" if age is not None and age < POLL_TIMEOUT + 10 else "offline", "last_poll_age_s": age})
            return
        if not BRIDGE.authed(self):
            return self._deny()
        if path == "/ext/next":
            # 扩展长轮询：挂起最多 POLL_TIMEOUT 秒，有命令即返回
            BRIDGE.ext_connected_at = time.time()   # 轮询到达即算在线（不是等到有命令才算）
            try:
                cmd = BRIDGE.cmd_queue.get(timeout=POLL_TIMEOUT)
            except queue.Empty:
                self.send_response(204)
                self.end_headers()
                return
            self._json(200, cmd)
            return
        if path == "/api/bookmarks":
            return self._json(200, BRIDGE.dispatch({"cmd": "list"}))
        if path == "/api/search":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("q", [""])[0]
            return self._json(200, BRIDGE.dispatch({"cmd": "search", "query": q}))
        if path == "/api/recyclebin":
            return self._json(200, BRIDGE.dispatch({"cmd": "binList"}))
        self._json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if not BRIDGE.authed(self):
            return self._deny()
        body = self._read_json()
        if path == "/ext/result":
            # 扩展回传执行结果
            with BRIDGE.results_cond:
                BRIDGE.results[body.get("id", "")] = body.get("result", {"ok": False, "error": "empty_result"})
                BRIDGE.results_cond.notify_all()
            return self._json(200, {"ok": True})
        if path == "/api/bookmarks":
            return self._json(200, BRIDGE.dispatch({"cmd": "create", "args": body}))
        if path == "/api/batch":
            # 批量：ops 数组逐条执行，返回每条成败，绝不整体失败
            return self._json(200, BRIDGE.dispatch({"cmd": "batch", "args": body}))
        if path == "/api/bookmarks/move":
            return self._json(200, BRIDGE.dispatch({"cmd": "move", "args": body}))
        if path == "/api/folders":
            return self._json(200, BRIDGE.dispatch({"cmd": "createFolder", "args": body}))
        if path == "/api/recyclebin/restore":
            return self._json(200, BRIDGE.dispatch({"cmd": "binRestore", "args": body}))
        self._json(404, {"ok": False, "error": "not_found"})

    def do_PATCH(self):
        path = urllib.parse.urlparse(self.path).path
        if not BRIDGE.authed(self):
            return self._deny()
        if path.startswith("/api/bookmarks/"):
            bid = path.rsplit("/", 1)[-1]
            args = self._read_json()
            args["id"] = bid   # 书签 id 并入 args：顶层 id 是命令关联号，不能占用
            return self._json(200, BRIDGE.dispatch({"cmd": "update", "args": args}))
        self._json(404, {"ok": False, "error": "not_found"})

    def do_DELETE(self):
        path = urllib.parse.urlparse(self.path).path
        if not BRIDGE.authed(self):
            return self._deny()
        body = self._read_json()
        if path.startswith("/api/bookmarks/"):
            bid = path.rsplit("/", 1)[-1]
            return self._json(200, BRIDGE.dispatch({"cmd": "delete", "args": {"id": bid}}))
        if path == "/api/recyclebin":
            return self._json(200, BRIDGE.dispatch({"cmd": "binPurge", "args": body}))
        self._json(404, {"ok": False, "error": "not_found"})


def main():
    global BRIDGE
    ap = argparse.ArgumentParser(description="Bookmark Organizer AI bridge")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--token", type=str, default="", help="使用指定令牌（如扩展侧随机生成的），否则读 .bridge-token 或自动生成")
    args = ap.parse_args()

    # 令牌优先级：--token 参数 > .bridge-token 文件 > 自动生成
    token = args.token.strip() or load_or_create_token()
    if args.token.strip() and open(TOKEN_FILE, encoding="utf-8").read().strip() != token if os.path.exists(TOKEN_FILE) else args.token.strip():
        with open(TOKEN_FILE, "w", encoding="utf-8") as f:
            f.write(token)
    BRIDGE = Bridge(token)
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)  # 只绑回环，不暴露局域网
    print(f"[bridge] listening on http://127.0.0.1:{args.port}")
    print(f"[bridge] pairing token: {token}")
    print(f"[bridge] token file:    {TOKEN_FILE}")
    print(f"[bridge] skill pack:    http://127.0.0.1:{args.port}/skill.zip")
    print("[bridge] waiting for extension poll & AI requests ...")
    srv.serve_forever()


if __name__ == "__main__":
    main()
