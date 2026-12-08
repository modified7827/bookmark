import { ref } from "vue";
import type { TreeNode } from "../../types";

// 回收站：删除的书签先存档于此（chrome.storage.local——扩展专用存储，
// 不受浏览器"清除网站数据"和常规清理软件影响），用户可恢复或彻底清除。
// 书签本身从书签树真删除，因此浏览器原生 UI 完全看不到回收站内容。

export interface RecycleBinEntry {
  binId: string;          // 回收站条目 id（与原书签 id 解耦）
  title: string;
  url: string;
  source?: "manual" | "deadlink" | "ai" | "duplicate";  // 来源：手动删除 / 死链删除（旧数据无此字段按手动展示）
  reason?: string;        // 死链删除时的原因（404/超时等）
  // 原始目录路径（含根）的标题链与末端父目录 id：恢复时优先按 id 放回，
  // 父目录已被用户删除则按标题链逐级重建
  pathTitles: string[];
  parentId?: string;
  dateAdded?: number;
  deletedAt: number;
}

const BIN_KEY = "recycleBin";
export const recycleBinVersion = ref(0);

const readBin = async (): Promise<RecycleBinEntry[]> => {
  const data = await chrome.storage.local.get(BIN_KEY);
  return data[BIN_KEY] ?? [];
};

const writeBin = async (entries: RecycleBinEntry[]) => {
  await chrome.storage.local.set({ [BIN_KEY]: entries });
  recycleBinVersion.value++;
};

export const listRecycleBin = readBin;

// 向上遍历父链捕获完整路径（含根标题）。供没有 fullPath 的场景（右键菜单等）使用
const capturePath = async (node: TreeNode): Promise<{ pathTitles: string[], parentId?: string }> => {
  const titles: string[] = [];
  let current = node.parentId;
  const firstParent = current;
  let hops = 0;
  while (current && hops < 20) {
    try {
      const [parent] = await chrome.bookmarks.get(current);
      if (!parent) break;
      titles.unshift(parent.title);
      current = parent.parentId;
      hops++;
    } catch {
      break;
    }
  }
  return { pathTitles: titles, parentId: firstParent };
};

// 入站：通用归档（全局回收站）。nodes 为书签节点；有 fullPath 直接用，否则向上遍历捕获
export const addToRecycleBin = async (nodes: TreeNode[], source: "manual" | "deadlink" | "ai" | "duplicate" = "manual", reasonOf?: (n: TreeNode) => string | undefined) => {
  const bin = await readBin();
  const now = Date.now();
  for (const node of nodes) {
    if (!node.url) continue;
    let pathTitles = (node.fullPath ?? []).map(seg => seg.title);
    let parentId = node.parentId;
    if (!pathTitles.length) {
      const captured = await capturePath(node);
      pathTitles = captured.pathTitles;
      parentId = parentId ?? captured.parentId;
    }
    bin.unshift({
      binId: `${node.id}-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: node.title,
      url: node.url,
      source,
      reason: reasonOf?.(node),
      pathTitles,
      parentId,
      dateAdded: node.dateAdded,
      deletedAt: now
    });
  }
  await writeBin(bin);
};

// 递归收集文件夹子树内全部书签节点（文件夹删除时归档用）
export const collectBookmarkDescendants = async (folderId: string): Promise<TreeNode[]> => {
  try {
    const tree = await chrome.bookmarks.getSubTree(folderId);
    const out: TreeNode[] = [];
    const walk = (n: chrome.bookmarks.BookmarkTreeNode) => {
      if (n.url) out.push(n as TreeNode);
      (n.children ?? []).forEach(walk);
    };
    walk(tree[0]);
    return out;
  } catch {
    return [];
  }
};

export const removeFromRecycleBin = async (binIds: string[]) => {
  const bin = await readBin();
  await writeBin(bin.filter(e => !binIds.includes(e.binId)));
};

// 手动清理：移除超过指定天数前加入的条目，返回清除数量。
// 无自动过期——条目永久保留，由用户在回收站页主动执行清理
export const purgeExpiredRecycleBin = async (days: number) => {
  const bin = await readBin();
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const kept = bin.filter(e => e.deletedAt > cutoff);
  if (kept.length !== bin.length) {
    await writeBin(kept);
  }
  return bin.length - kept.length;
};

export const clearRecycleBin = async () => {
  await writeBin([]);
};

// 恢复：优先原父目录（id 还在就直接放回）；父目录没了则按标题链在根下逐级重建
const findNode = async (id: string): Promise<chrome.bookmarks.BookmarkTreeNode | null> => {
  try {
    const [node] = await chrome.bookmarks.get(id);
    return node ?? null;
  } catch {
    return null;
  }
};

const ensureFolderPath = async (pathTitles: string[]): Promise<string | undefined> => {
  // pathTitles 含根标题（如"书签栏"），根不重建——取书签树根作为起点逐级匹配/创建
  if (!pathTitles.length) return undefined;
  const tree = await chrome.bookmarks.getTree();
  // 第一层（书签栏/其他书签）在树根的直接子级里按标题匹配；找不到则用第一个根
  const roots = tree[0]?.children ?? [];
  const titles = [...pathTitles];
  let node = roots.find(n => n.title === titles[0]);
  if (!node) {
    node = roots[0];
    if (!node) return undefined;
  } else {
    titles.shift();
  }
  let currentId: string = node.id;
  for (const title of titles) {
    const children = await chrome.bookmarks.getChildren(currentId);
    let folder = children.find((c: chrome.bookmarks.BookmarkTreeNode) => !c.url && c.title === title);
    if (!folder) {
      folder = await chrome.bookmarks.create({ parentId: currentId, title });
    }
    currentId = folder.id;
  }
  return currentId;
};

export const restoreFromRecycleBin = async (binIds: string[]): Promise<number> => {
  const bin = await readBin();
  const targets = bin.filter(e => binIds.includes(e.binId));
  let restored = 0;
  for (const entry of targets) {
    try {
      let parentId: string | undefined;
      // 父目录仍存且是文件夹则直接放回
      if (entry.parentId) {
        const parent = await findNode(entry.parentId);
        if (parent && !parent.url) parentId = parent.id;
      }
      if (!parentId) {
        parentId = await ensureFolderPath(entry.pathTitles);
      }
      await chrome.bookmarks.create({
        parentId,
        title: entry.title,
        url: entry.url
      });
      restored++;
    } catch (e) {
      console.warn("restore failed", entry.title, e);
    }
  }
  if (restored) {
    await writeBin(bin.filter(e => !binIds.includes(e.binId)));
  }
  return restored;
};
