import type { TreeNode } from "../../types";
import { ref } from "vue";
import { storageSet } from "@/util/storage";
import { BOOKMARK_ORGANIZER_GROUP_ORDER_KEY, BOOKMARK_ORGANIZER_PINNED_KEY } from "@/util/constants";

// 顺序/置顶重置的跨页面同步：首页组件 keep-alive 不会重挂载，
// 设置页重置存储后靠版本号通知 organizer 重读（与回收站 recycleBinVersion 同模式）
export const organizerOrderVersion = ref(0);
export const resetOrganizerOrderState = () => {
  storageSet(BOOKMARK_ORGANIZER_GROUP_ORDER_KEY, []);
  storageSet(BOOKMARK_ORGANIZER_PINNED_KEY, []);
  organizerOrderVersion.value++;
};

export type OrganizerGroup = {
  id: string;
  node: TreeNode;
  pathParts: string[];
  items: TreeNode[];
  subfolderCount: number;
  tone: string;
};


export const isFolderNode = (node: TreeNode) => !node.url;

export const isOrganizeRow = (node: TreeNode) => !isFolderNode(node);

/**
 * 所有真实目录都作为整理目标展示；即使暂时只包含子目录，也允许直接拖入书签。
 */
export const isOrganizerCardFolder = (node: TreeNode) => isFolderNode(node);

export const findBookmarkRoot = (allBookmark: Record<string, TreeNode>) => {
  return Object.values(allBookmark).find(node => !node.parentId);
};

const groupTone = (id: string) => {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return `hsl(${hash % 360} 68% 48%)`;
};

const createGroup = (node: TreeNode): OrganizerGroup => {
  // fullPath 第一段是浏览器书签树根节点，扁平路径中不展示。
  const parentParts = (node.fullPath ?? []).slice(1).map(part => part.title || "未命名");
  const pathParts = [...parentParts, node.title || "未命名"];
  const children = node.children ?? [];
  const items = children.filter(isOrganizeRow).map(item => {
    const organizeItem = item as TreeNode;
    return organizeItem;
  });
  return {
    id: node.id,
    node,
    pathParts,
    items,
    subfolderCount: children.filter(isFolderNode).length,
    tone: groupTone(node.id)
  };
};

/**
 * 按浏览器书签树的原始深度优先顺序拍平目录，避免对象数字键重排导致目录顺序漂移。
 */
export const flattenOrganizerGroups = (allBookmark: Record<string, TreeNode>) => {
  const root = findBookmarkRoot(allBookmark);
  const groups: OrganizerGroup[] = [];
  const walk = (node: TreeNode) => {
    (node.children ?? []).forEach(child => {
      if (!isFolderNode(child)) {
        return;
      }
      if (isOrganizerCardFolder(child)) {
        groups.push(createGroup(child));
      }
      walk(child);
    });
  };
  if (root) {
    walk(root);
  }
  return groups;
};

/**
 * 已保存顺序优先；新建目录自动追加到尾部，避免影响用户已经整理好的顺序。
 */
export const resolveGroupOrder = (naturalIds: string[], savedOrder: string[] = []) => {
  const naturalSet = new Set(naturalIds);
  const ordered: string[] = [];
  savedOrder.forEach(id => {
    if (naturalSet.has(id) && !ordered.includes(id)) {
      ordered.push(id);
    }
  });
  naturalIds.forEach(id => {
    if (!ordered.includes(id)) {
      ordered.push(id);
    }
  });
  return ordered;
};

export const moveGroupOrder = (orderedIds: string[], sourceId: string, targetId: string, after: boolean) => {
  if (sourceId === targetId) {
    return [...orderedIds];
  }
  const sourceIndex = orderedIds.indexOf(sourceId);
  if (sourceIndex === -1) {
    return [...orderedIds];
  }
  const next = [...orderedIds];
  const [moved] = next.splice(sourceIndex, 1);
  let targetIndex = next.indexOf(targetId);
  if (targetIndex === -1) {
    return [...orderedIds];
  }
  if (after) {
    targetIndex += 1;
  }
  next.splice(targetIndex, 0, moved);
  return next;
};

export const pinGroupOrder = (orderedIds: string[], targetId: string) => {
  return [targetId, ...orderedIds.filter(id => id !== targetId)];
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/**
 * 同源向下移动时，源书签先从视觉列表移除，因此目标插入位置需要向前补一位。
 */
export const normalizeBookmarkDropIndex = (
  rawIndex: number,
  sourceVisualIndex: number,
  itemCount: number,
  sameFolder: boolean
) => {
  let nextIndex = rawIndex;
  if (sameFolder && sourceVisualIndex !== -1 && sourceVisualIndex < nextIndex) {
    nextIndex -= 1;
  }
  const maxIndex = sameFolder ? Math.max(itemCount - 1, 0) : itemCount;
  return clamp(nextIndex, 0, maxIndex);
};

/**
 * chrome.bookmarks.move 的 index 是“插入到移动前该序号元素之前”。
 * 这里把瀑布流中的可见行序号换算成真实子节点序号，避开隐藏子目录造成的错位。
 */
export const getBookmarkMoveIndex = (children: TreeNode[], itemId: string, visualIndex: number) => {
  const visibleRows = children.filter(child => isOrganizeRow(child) && child.id !== itemId);
  if (visibleRows.length === 0) {
    return 0;
  }
  if (visualIndex >= visibleRows.length) {
    return (visibleRows[visibleRows.length - 1].index ?? visibleRows.length - 1) + 1;
  }
  return visibleRows[visualIndex].index ?? visualIndex;
};
