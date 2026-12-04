#!/usr/bin/env node
// Bookmark Organizer 桥接客户端（Node 18+ 零依赖，原生 fetch）
// 用法见 SKILL.md；令牌存于 bridge/.bridge-token
// 注意：Node 原生 fetch 不读系统代理 env，天然直连回环——这正是要的行为

export class BookmarkBridge {
  constructor({ port = 24680, token = "" } = {}) {
    this.base = `http://127.0.0.1:${port}`;
    this.token = token;
  }

  async _req(method, path, body, params) {
    const url = new URL(this.base + path);
    if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const resp = await fetch(url, {
      method,
      headers: { "X-Bridge-Token": this.token, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (resp.status === 204) return { ok: true };
    return resp.json();
  }

  health() { return fetch(`${this.base}/health`).then(r => r.json()); }
  listAll() { return this._req("GET", "/api/bookmarks"); }
  search(q) { return this._req("GET", "/api/search", undefined, { q }); }
  create(url, title = "", folderPath = "") { return this._req("POST", "/api/bookmarks", { url, title, folderPath }); }
  update(id, fields) { return this._req("PATCH", `/api/bookmarks/${id}`, fields); }
  move(id, folderPath) { return this._req("POST", "/api/bookmarks/move", { id, folderPath }); }
  createFolder(folderPath) { return this._req("POST", "/api/folders", { folderPath }); }
  // 删除 = 进回收站，可恢复，非永久删除
  delete(id) { return this._req("DELETE", `/api/bookmarks/${id}`); }
  binList() { return this._req("GET", "/api/recyclebin"); }
  binRestore(binIds) { return this._req("POST", "/api/recyclebin/restore", { binIds }); }
  // 彻底清除，不可恢复——调用前必须得到用户明确确认
  binPurge(binIds) { return this._req("DELETE", "/api/recyclebin", { binIds }); }
  // 批量：ops=[{op:"move",id,folderPath},{op:"create",url,title,folderPath},{op:"update",id,title},{op:"delete",id}]
  // 返回逐条结果 [{index, ok, ...}]，失败项按 index 重试
  batch(ops) { return this._req("POST", "/api/batch", { ops }); }
}
