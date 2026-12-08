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
