# Bookmark Organizer AI Skill

Control the user's browser bookmarks through the local bridge. The extension executes every operation inside the browser, so results are identical to manual use — **deletes go to the extension's recycle bin, not permanent deletion**.

## Connection

- Base URL: `http://127.0.0.1:{PORT}` (default 24680; user configures it in extension Settings → AI 接口服务)
- Auth header on every API call: `X-Bridge-Token: {TOKEN}`
- Token location: `bridge/.bridge-token` next to `server.py` (auto-generated on first run)
- Extension must have **AI 接口服务** enabled and the bridge running. Check first:

```
GET /health            → {"ok":true,"extension":"online"|"offline"}   (no token needed)
GET /skill.zip         → this skill pack                                (no token needed)
```

Requests to 127.0.0.1 MUST bypass HTTP proxies — system/env proxies will hijack localhost requests into 502s. In Python use `ProxyHandler({})` (client.py already does this); in curl add `--noproxy 127.0.0.1`; in Node/fetch the global fetch does not read env proxies by default.

If the bridge is unreachable, start it with `python server.py --port {PORT} --token {TOKEN}` — `server.py` is included in this pack, no repo needed. If extension shows "offline", ask the user to enable AI 接口服务 in settings and paste the token.

## API (all JSON)

| Method | Path | Body | Effect |
|---|---|---|---|
| GET    | /api/bookmarks          | - | Full tree, flat list: `{id,title,url,path,parentId}` |
| GET    | /api/search?q=kw        | - | Title/URL/path match → same shape as list |
| POST   | /api/bookmarks          | `{url,title?,folderPath?}` | Create bookmark (folderPath like `"收藏夹栏/工具"`, auto-created if missing; default = bookmarks bar root) |
| PATCH  | /api/bookmarks/{id}     | `{title?}` and/or `{url?}` | Rename / change URL |
| POST   | /api/bookmarks/move     | `{id,folderPath}` | Move into folder (auto-created if missing) |
| DELETE | /api/bookmarks/{id}     | - | Delete → **goes to recycle bin**, restorable |
| POST   | /api/folders            | `{folderPath}` | Create nested folder path |
| GET    | /api/recyclebin         | - | Bin entries `{binId,title,url,source,reason,path,deletedAt}` |
| POST   | /api/batch              | `{"ops":[{op,...}]}` | **Bulk ops** — execute many ops in one call; returns per-item `[{index,ok,...}]`, never fails wholesale |
| POST   | /api/recyclebin/restore | `{binIds:[..]}` | Restore to original path |
| DELETE | /api/recyclebin         | `{binIds:[..]}` | Purge permanently (irreversible — confirm with user) |

## Response shape

`{"ok":true,"data":...}` or `{"ok":false,"error":"...","detail":"..."}`. `error:"timeout"` means the extension didn't respond in 30s — service off or browser closed; do NOT retry blindly, tell the user.

## Bulk workflow (classification etc.)

For mass operations (e.g. local classification of hundreds of bookmarks): **always batch, never loop single calls**.

1. `GET /api/bookmarks` — pull the whole flat list with paths in ONE call
2. Classify/decide locally
3. `POST /api/batch` with `{"ops":[...]}` where each op is `{op:"move",id,folderPath}` / `{op:"create",url,title,folderPath}` / `{op:"update",id,title|url}` / `{op:"delete",id}`
4. Response `{"ok":true,"data":[{"index":0,"ok":true},{"index":3,"ok":false,"error":"..."}]}` — retry only the failed `index` entries, everything else already landed

One batch call moves ~300 bookmarks in about a second; 300 single calls take a minute and each can time out individually.

## Safety contract

- Prefer `move`/`update` over `delete` when the goal is reorganization.
- Never call `DELETE /api/recyclebin` (permanent purge) without explicit user confirmation — it bypasses the safety net.
- Deleting a folder id archives all descendant bookmarks individually and removes the folder.
- IDs are the browser's bookmark ids; `path` fields use `/` separators and include the root folder title (e.g. `收藏夹栏/开发/前端`).

## Client

`client.py` (stdlib-only) and `client.mjs` (Node 18+, zero-dep fetch) are ready wrappers:

```js
import { BookmarkBridge } from "./client.mjs";
const b = new BookmarkBridge({ port: 24680, token: "..." });
await b.batch([{ op: "move", id: "12", folderPath: "收藏夹栏/开发" }]);
```



```python
from client import BookmarkBridge
b = BookmarkBridge(port=24680, token=open("bridge/.bridge-token").read().strip())
b.search("github")
b.create("https://example.com", title="Example", folder_path="收藏夹栏/稍后读")
b.delete("1234")          # → recycle bin, restorable
b.bin_restore(["binId"])  # put it back
```
