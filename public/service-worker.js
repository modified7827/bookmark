const updateIcon = () => {
    chrome.storage.local.get().then(r => {
        let customIcon = r.customIcon;
        if (customIcon) {
            chrome.action.setIcon({path: customIcon});
        }
    })
};
chrome.runtime.onStartup.addListener(updateIcon);
// ==================== AI 接口服务（本地桥接客户端） ====================
// 扩展无法监听端口，只能外连：对 http://127.0.0.1:{port}/ext/next 做长轮询取命令，
// 执行后 POST /ext/result 回传。服务默认关闭，用户在设置中开启并粘贴配对令牌。
// SW 可能被浏览器休眠回收：由 alarms 兜底唤醒重启轮询；桥接侧最多等 30s。

const AI_SVC_KEY = "aiService";       // chrome.storage.local: {enabled,port,token}
const BIN_KEY = "recycleBin";         // 与页面端 recycleBin.ts 同一存储键
let aiPolling = false;

const getSvc = async () => (await chrome.storage.local.get(AI_SVC_KEY))[AI_SVC_KEY] ?? { enabled: false };

const flattenTree = (nodes, trail, out) => {
  for (const n of nodes) {
    const path = [...trail, n.title].filter(Boolean);
    if (n.url) out.push({ id: n.id, title: n.title, url: n.url, path: path.join("/"), parentId: n.parentId, dateAdded: n.dateAdded });
    if (n.children) flattenTree(n.children, path, out);
  }
  return out;
};

// 按标题链（含根）逐级找/建文件夹，返回末端文件夹 id
const ensureFolderPath = async (folderPath) => {
  const segs = String(folderPath || "").split("/").map(s => s.trim()).filter(Boolean);
  const [root] = await chrome.bookmarks.getChildren("0");
  let parent = null;
  if (segs.length) {
    const roots = await chrome.bookmarks.getChildren("0");
    const hit = roots.find(r => r.title === segs[0]);
    parent = hit || roots[0];          // 根标题不匹配则落默认根（书签栏）
    if (!hit) segs.unshift(parent.title);
    segs.shift();
  } else {
    parent = roots[0];
  }
  for (const title of segs) {
    const kids = await chrome.bookmarks.getChildren(parent.id);
    parent = kids.find(k => !k.url && k.title === title) || await chrome.bookmarks.create({ parentId: parent.id, title });
  }
  return parent.id;
};

const capturePath = async (node) => {
  const titles = [];
  let cur = node.parentId, hops = 0;
  while (cur && hops++ < 20) {
    try { const [p] = await chrome.bookmarks.get(cur); if (!p) break; titles.unshift(p.title); cur = p.parentId; }
    catch { break; }
  }
  return titles;
};

const archiveToBin = async (nodes) => {
  const bin = (await chrome.storage.local.get(BIN_KEY))[BIN_KEY] ?? [];
  const now = Date.now();
  for (const n of nodes) {
    if (!n.url) continue;
    bin.unshift({ binId: `${n.id}-${now}-${Math.random().toString(36).slice(2, 6)}`, title: n.title, url: n.url, source: "ai", pathTitles: await capturePath(n), parentId: n.parentId, dateAdded: n.dateAdded, deletedAt: now });
  }
  await chrome.storage.local.set({ [BIN_KEY]: bin });
};

const collectDescendants = (node, out = []) => {
  if (node.url) out.push(node);
  (node.children || []).forEach(k => collectDescendants(k, out));
  return out;
};

const restoreBin = async (binIds) => {
  const bin = (await chrome.storage.local.get(BIN_KEY))[BIN_KEY] ?? [];
  let restored = 0;
  const keep = [];
  for (const e of bin) {
    if (!binIds.includes(e.binId)) { keep.push(e); continue; }
    let parentId = null;
    if (e.parentId) { try { const [p] = await chrome.bookmarks.get(e.parentId); if (p) parentId = p.id; } catch {} }
    if (!parentId) parentId = await ensureFolderPath(e.pathTitles.join("/"));
    try { await chrome.bookmarks.create({ parentId, title: e.title, url: e.url }); restored++; }
    catch { keep.push(e); }
  }
  await chrome.storage.local.set({ [BIN_KEY]: keep });
  return restored;
};

const execCmd = async (cmd) => {
  const { cmd: op, id, args = {}, query } = cmd;
  switch (op) {
    case "ping": return { ok: true, data: "pong" };
    case "list": {
      const tree = await chrome.bookmarks.getTree();
      return { ok: true, data: flattenTree(tree[0].children || [], [], []) };
    }
    case "search": {
      const tree = await chrome.bookmarks.getTree();
      const all = flattenTree(tree[0].children || [], [], []);
      const kws = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
      return { ok: true, data: all.filter(b => kws.every(k => `${b.title} ${b.url} ${b.path}`.toLowerCase().includes(k))) };
    }
    case "create": {
      const parentId = await ensureFolderPath(args.folderPath || "");
      const node = await chrome.bookmarks.create({ parentId, title: args.title || args.url, url: args.url });
      return { ok: true, data: { id: node.id } };
    }
    case "createFolder": return { ok: true, data: { id: await ensureFolderPath(args.folderPath || "") } };
    case "update": {
      const changes = {};
      if (args.title !== undefined) changes.title = args.title;
      if (args.url !== undefined) changes.url = args.url;
      const node = await chrome.bookmarks.update(cmd.id, changes);
      return { ok: true, data: { id: node.id } };
    }
    case "move": {
      const parentId = await ensureFolderPath(args.folderPath || "");
      const node = await chrome.bookmarks.move(cmd.id ?? args.id, { parentId });
      return { ok: true, data: { id: node.id } };
    }
    case "delete": {
      const [sub] = await chrome.bookmarks.getSubTree(cmd.id);
      const nodes = sub.url ? [sub] : collectDescendants(sub);
      if (nodes.length) await archiveToBin(nodes);   // AI 删除同样进回收站（source:"ai"）
      await chrome.bookmarks.removeTree(cmd.id);
      return { ok: true, data: { removed: nodes.length } };
    }
    case "binList": return { ok: true, data: (await chrome.storage.local.get(BIN_KEY))[BIN_KEY] ?? [] };
    case "binRestore": return { ok: true, data: { restored: await restoreBin(args.binIds || []) } };
    case "binPurge": {
      const bin = (await chrome.storage.local.get(BIN_KEY))[BIN_KEY] ?? [];
      const gone = (args.binIds || []);
      await chrome.storage.local.set({ [BIN_KEY]: bin.filter(e => !gone.includes(e.binId)) });
      return { ok: true, data: { purged: gone.length } };
    }
    case "batch": {
      // 批量执行：逐条隔离错误，返回与输入等长的结果数组，AI 可按 index 精准重试
      const ops = Array.isArray(args.ops) ? args.ops : [];
      const results = [];
      for (let i = 0; i < ops.length; i++) {
        try { results.push({ index: i, ...(await execCmd({ cmd: ops[i].op, id: ops[i].id, args: ops[i] })) }); }
        catch (e) { results.push({ index: i, ok: false, error: "exec_failed", detail: String(e && e.message || e) }); }
      }
      return { ok: true, data: results };
    }
    default: return { ok: false, error: "unknown_cmd" };
  }
};

const aiPollOnce = async ({ port, token }) => {
  const resp = await fetch(`http://127.0.0.1:${port}/ext/next`, { headers: { "X-Bridge-Token": token } });
  if (resp.status === 204) return;
  if (!resp.ok) throw new Error(`bridge ${resp.status}`);
  const cmd = await resp.json();
  let result;
  try { result = await execCmd(cmd); }
  catch (e) { result = { ok: false, error: "exec_failed", detail: String(e && e.message || e) }; }
  await fetch(`http://127.0.0.1:${port}/ext/result`, { method: "POST", headers: { "X-Bridge-Token": token, "Content-Type": "application/json" }, body: JSON.stringify({ id: cmd.id, result }) });
};

const aiPollLoop = async () => {
  if (aiPolling) return;
  aiPolling = true;
  try {
    while (true) {
      const svc = await getSvc();
      if (!svc.enabled || !svc.token) break;
      try { await aiPollOnce(svc); }
      catch { await new Promise(r => setTimeout(r, 3000)); }   // 桥接未启动/断开：静默重试
    }
  } finally {
    aiPolling = false;
  }
};

// 兜底唤醒：SW 被回收后由 alarm 拉起重连（周期为 MV3 允许的最小粒度）
chrome.alarms.onAlarm.addListener(a => { if (a.name === "aiBridgeTick") aiPollLoop(); });
chrome.runtime.onStartup.addListener(aiPollLoop);
chrome.runtime.onInstalled.addListener(aiPollLoop);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[AI_SVC_KEY]) aiPollLoop();
});
chrome.alarms.create("aiBridgeTick", { periodInMinutes: 1 });
