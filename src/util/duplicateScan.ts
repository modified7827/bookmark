// 重复书签检测：纯本地即时分析，无网络请求、无需任何权限
// 设计原则：规范化规则保守——宁可漏报不可错杀；用户肉眼复核分组后才进回收站
import type { TreeNode } from "../../types";

// 跟踪参数黑名单：这些参数不影响页面内容，仅作营销归因
// 刻意保守——查询参数本身绝不整体删除（大量站点靠它区分内容，如 ?id= ?page= ?v=）
const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "fbclid", "gclid", "dclid", "msclkid", "spm", "igshid", "mc_cid", "mc_eid",
  "ref_src", "ref_url"
]);

// URL 规范化：同一条内容的不同收藏形态归一到同一个 key
// 归一维度：协议等价（http/https）、www 前缀、hash 锚点、末尾斜杠、跟踪参数、参数顺序
// 不归一的：路径大小写（技术上敏感）、非跟踪类查询参数（保守）
export const normalizeBookmarkUrl = (raw: string): string | null => {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.host.toLowerCase().replace(/^www\./, "");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  const params = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING_PARAMS.has(k.toLowerCase()))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = params.map(([k, v]) => `${k}=${v}`).join("&");
  return `${host}${path}${qs ? "?" + qs : ""}`;
};

export interface DuplicateItem {
  id: string;
  title: string;
  url: string;
  dateAdded?: number;
  pathText: string;
}

export interface DuplicateGroup {
  key: string;
  items: DuplicateItem[];
}

// 从书签树收集重复分组：key 相同且数量 ≥2 的为一组，按组大小降序
export const collectDuplicateGroups = (nodes: TreeNode[]): DuplicateGroup[] => {
  const map = new Map<string, DuplicateItem[]>();
  for (const n of nodes) {
    if (!n.url) continue;
    const key = normalizeBookmarkUrl(n.url);
    if (!key) continue;
    const pathText = (n.fullPath ?? []).map(seg => seg.title).filter(Boolean).join(" / ");
    const item: DuplicateItem = { id: n.id, title: n.title, url: n.url, dateAdded: n.dateAdded, pathText };
    const list = map.get(key);
    if (list) {
      list.push(item);
    } else {
      map.set(key, [item]);
    }
  }
  return [...map.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({
      key,
      // 组内默认排序：添加时间早的在前（最早收藏者通常是"正主"，默认保留它）
      items: items.sort((a, b) => (a.dateAdded ?? 0) - (b.dateAdded ?? 0))
    }))
    .sort((a, b) => b.items.length - a.items.length);
};

// ==================== 疑似重复（前缀/参数变体） ====================
// 精确检测管"确实一样"，疑似检测管"开头一样后面不一样"——展示完整 URL 让用户自己判断
// 两条高精度规则，宁可少报：
//   A. host+path 相同，一边无查询参数一边有（ tracking 剥剩的）：极可能是同一页
//   B. host+path 相同，查询参数不同但至少共享一个相同 param=value：同页不同变体
//   （反面案例 youtube.com/watch?v=A vs ?v=B 什么都不共享——不命中，避免误报噪声）

const keyWithoutQuery = (key: string) => key.split("?")[0];

const queryOf = (key: string): [string, string][] => {
  const idx = key.indexOf("?");
  if (idx < 0) return [];
  return key.slice(idx + 1).split("&").filter(Boolean).map(pair => {
    const eq = pair.indexOf("=");
    return eq < 0 ? [pair, ""] : [pair.slice(0, eq), pair.slice(eq + 1)];
  });
};

export const collectSuspectGroups = (nodes: TreeNode[], confirmedKeys: Set<string>): DuplicateGroup[] => {
  // 按 host+path 分桶（忽略全部查询参数）
  const buckets = new Map<string, { key: string; item: DuplicateItem }[]>();
  for (const n of nodes) {
    if (!n.url) continue;
    const key = normalizeBookmarkUrl(n.url);
    if (!key) continue;
    // 已被精确检测命中的条目不重复出现在疑似区，避免同一条两处展示的困扰
    if (confirmedKeys.has(key)) continue;
    const pathText = (n.fullPath ?? []).map(seg => seg.title).filter(Boolean).join(" / ");
    const item: DuplicateItem = { id: n.id, title: n.title, url: n.url, dateAdded: n.dateAdded, pathText };
    const bk = keyWithoutQuery(key);
    const list = buckets.get(bk);
    if (list) {
      list.push({ key, item });
    } else {
      buckets.set(bk, [{ key, item }]);
    }
  }

  const result: DuplicateGroup[] = [];
  for (const [bk, entries] of buckets) {
    // 桶内必须有至少两个不同的规范化 key——完全一样的是精确重复不是疑似
    const distinctKeys = new Set(entries.map(e => e.key));
    if (distinctKeys.size < 2) continue;
    const hasEmptyQuery = entries.some(e => !e.key.includes("?"));
    // 规则 B：存在一对条目共享至少一个相同 param=value
    let sharedHit = false;
    outer: for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const qa = queryOf(entries[i].key);
        const qb = new Set(queryOf(entries[j].key).map(([k, v]) => `${k}=${v}`));
        if (qa.some(([k, v]) => qb.has(`${k}=${v}`))) {
          sharedHit = true;
          break outer;
        }
      }
    }
    if (!hasEmptyQuery && !sharedHit) continue;
    // 同一 key 只留一个代表（同 key 多条是精确重复的事，这里不重复算）
    const seen = new Set<string>();
    const items: DuplicateItem[] = [];
    for (const e of entries) {
      if (seen.has(e.key)) continue;
      seen.add(e.key);
      items.push(e.item);
    }
    if (items.length < 2) continue;
    result.push({
      key: bk,
      items: items.sort((a, b) => (a.dateAdded ?? 0) - (b.dateAdded ?? 0))
    });
  }
  return result.sort((a, b) => b.items.length - a.items.length);
};
