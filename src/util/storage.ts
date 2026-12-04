import type {TreeNode} from "../../types";
import {FREQUENTLY_USED_BOOKMARKS_KEY} from "@/util/constants";
import {ref} from "vue";

export const bookmarkUsageVersion = ref(0);

export const storageGet = <T = any>(key: string): T | undefined => {
    let item = localStorage.getItem(key);
    if (item) {
        return JSON.parse(item);
    }
};

export const storageSet = (key: string, data: any) => {
    return localStorage.setItem(key, JSON.stringify(data));
};


export const updateFrequentlyUsedBookmarks = (node: TreeNode, act: "add" | "del" = "add") => {
    let frequentlyUsedBookmarks = storageGet<TreeNode[]>(FREQUENTLY_USED_BOOKMARKS_KEY) || [];
    let findBookmarkIdx = frequentlyUsedBookmarks.findIndex(v => node.id === v.id);
    let findBookmark = frequentlyUsedBookmarks[findBookmarkIdx];
    if (act === "del") {
        if (findBookmark) {
            frequentlyUsedBookmarks.splice(findBookmarkIdx, 1);
        }
    } else if (act === "add") {
        if (!findBookmark) {
            findBookmark = {
                ...node,
                count: 0
            };
            frequentlyUsedBookmarks.unshift(findBookmark);
        }
        if (findBookmark.count !== undefined) {
            ++findBookmark.count;
        }
        findBookmark.lastUsedAt = Date.now();
    }
    storageSet(FREQUENTLY_USED_BOOKMARKS_KEY, frequentlyUsedBookmarks.sort((a, b) => (b.count ?? 0) - (a.count ?? 0)));
    bookmarkUsageVersion.value++;
}

export const getBookmarkUsageMap = () => {
    const list = storageGet<TreeNode[]>(FREQUENTLY_USED_BOOKMARKS_KEY) || [];
    return Object.fromEntries(list.map(node => [node.id, {count: node.count ?? 0, lastUsedAt: node.lastUsedAt}]));
}
// 会话级使用数据快照：页面生命周期内冻结排序输入。智能排序若实时响应使用数据，
// 用户刚操作（打开书签）卡片就会跳位；改为加载时固定、页面不刷新位置不变，下次进入再按最新数据重排
let sessionUsageMapCache: Record<string, { count?: number, lastUsedAt?: number }> | null = null;
export const getSessionUsageMap = () => {
    if (!sessionUsageMapCache) {
        sessionUsageMapCache = getBookmarkUsageMap();
    }
    return sessionUsageMapCache;
}
