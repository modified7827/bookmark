import { i18n } from "@/i18n/i18n";
import { useSettingStore } from "@/store/settingStore";
import { createTab, isFirefox, resizeWidthContainer } from "@/util/appUtil";
import { fuzzySearchBookmarks } from "@/util/bookmarkSearch";
import { bookmarkUsageScore, withUsage } from "@/util/bookmarkUsage";
import {
  FREQUENTLY_USED_BOOKMARKS_KEY,
  PROVIDE_APP_DATA_KEY,
  SEPARATOR
} from "@/util/constants";
import { getBookmarkUsageMap, storageGet, storageSet, updateFrequentlyUsedBookmarks } from "@/util/storage";
import { sort } from "radash";
import { computed, inject, nextTick, reactive } from "vue";
import type { AppData, TreeNode } from "../../types";
import debounce from "debounce";
const cutNodes = reactive<TreeNode[]>([]);
export const allBookmark: {
  [k: string]: TreeNode
} = reactive({}) as { [k: string]: TreeNode };
let searchVersion = 0;
let lastSearchQuery = "";

export const getTree = async () => {
  return await chrome.bookmarks.getTree();
}

export const setAllBookmark = (bookmarks: TreeNode[]) => {
  const getBookmark = (findBookmarks: TreeNode[], parentPath: TreeNode[] = []) => {
    findBookmarks.forEach(b => {
      allBookmark[b.id] = b;
      allBookmark[b.id].fullPath = parentPath;
      if (b.children) {
        getBookmark(b.children, [...parentPath, { title: b.title, id: b.id }])
      }
    })
  }
  Object.keys(allBookmark).forEach(key => delete allBookmark[key]);
  getBookmark(bookmarks);
}

export const updateAllBookmark = async () => {
  setAllBookmark(await getTree());
}

export type SpecialTreeNodeKey = "search" | "frequently" | "recently";

export type SpecialTreeNode = {
  [k in SpecialTreeNodeKey]: TreeNode
}

export const useAppData = () => {
  let data = inject<AppData>(PROVIDE_APP_DATA_KEY)!;
  let settingStore = useSettingStore();

  const runSearch = async () => {
    const version = ++searchVersion;
    const query = data.search.trim();
    if (!query) {
      closeSearch();
      return;
    }
    if (!Object.keys(allBookmark).length) {
      await updateAllBookmark();
    }
    if (version !== searchVersion || data.search.trim() !== query) {
      return;
    }
    const usageMap = getBookmarkUsageMap();
    const usageOptions = {
      frequency: settingStore.organizerSortByFrequency,
      recent: settingStore.organizerSortByRecent
    };
    const usageScore = (node: TreeNode) => bookmarkUsageScore(withUsage(node, usageMap), usageOptions);
    const result = fuzzySearchBookmarks(allBookmark, query, 100, usageScore).map(node => ({ ...withUsage(node, usageMap) }));
    // 查询词变化时重置高亮到第一个可打开结果；同词重复搜索（键盘导航触发）时保持当前高亮位置
    if (query !== lastSearchQuery) {
      data.searchActiveIndex = Math.max(0, result.findIndex(node => node.url));
      lastSearchQuery = query;
    } else {
      data.searchActiveIndex = Math.min(data.searchActiveIndex, Math.max(result.length - 1, 0));
    }
    if (getLastNode().id !== specialTreeNode.search.id) {
      data.navigator.push(specialTreeNode.search)
    }
    await replaceTree(result, "search");
  }
  const onSearch = debounce(runSearch, Math.min(settingStore.delaySearch ?? 180, 180))

  const closeSearch = () => {
    searchVersion++;
    lastSearchQuery = "";
    data.search = '';
    if (getLastNode().id === specialTreeNode.search.id) {
      data.navigator.pop();
      void reloadCurrentNode();
    }
  }

  /*特殊节点*/
  const specialTreeNode: SpecialTreeNode = reactive({
    search: {
      id: "-1",
      title: computed(() => i18n.global.t("searchResult")),
    },
    frequently: {
      id: "-2",
      title: computed(() => i18n.global.t("frequentlyBookmark")),
    },
    recently: {
      id: "-3",
      title: computed(() => i18n.global.t("recentlyBookmark")),
    }
  })

  const isSpecialTreeNode = (id: string) => {
    return Object.values(specialTreeNode).some(v => v.id === id);
  }

  const getSpecialTreeNodeKey = (id: string) => {
    return Object.keys(specialTreeNode).find((v) => specialTreeNode[v as SpecialTreeNodeKey].id === id) as SpecialTreeNodeKey;
  }

  const replaceTree = async (treeNodes: TreeNode[], type?: string) => {
    treeNodes.forEach(v => {
      v.type = type ?? ""
      if (!v.url && v.title === SEPARATOR) {
        v.isSeparator = true;
      }
    });
    data.bookmarkTree.splice(0, data.bookmarkTree.length, ...treeNodes);
    await nextTick()
    await resizeWidthContainer();
  }
  const loadNodeContent = async (node: TreeNode) => {
    //常用书签
    if (node.id === specialTreeNode.frequently.id) {
      if (!settingStore.enableFrequentlyUsedBookmarks) {
        return false;
      }
      /*每次刷新已变更、已删除的书签*/
      await updateAllBookmark();
      let frequentlyUsedBookmarks = storageGet<TreeNode[]>(FREQUENTLY_USED_BOOKMARKS_KEY) || [];
      let refreshFrequentlyUsedBookmarks: TreeNode[] = [];
      frequentlyUsedBookmarks.forEach(v => {
        if (allBookmark[v.id]) {
          refreshFrequentlyUsedBookmarks.push(Object.assign(v, allBookmark[v.id] ?? {}));
        }
      })
      storageSet(FREQUENTLY_USED_BOOKMARKS_KEY, refreshFrequentlyUsedBookmarks);
      await replaceTree(refreshFrequentlyUsedBookmarks, "frequently");
    } else if (node.id === specialTreeNode.recently.id) {
      let list = sort(Object.values(allBookmark).filter(v => v.url), a => a.dateAdded || 0, true)
      replaceTree(list.slice(0, 100), "recently")
      await nextTick()
    }
    // 搜索结果
    else if (node.id === specialTreeNode.search.id) {
      await runSearch()
    } else {
      let nodeId = node.id;
      // 兼容firfox
      if (nodeId === "0") {
        if (await isFirefox()) {
          nodeId = "root________"
          data.isFirefox = true;
        }
      }
      let list = await chrome.bookmarks.getChildren(nodeId);
      await replaceTree(list);
    }
    return true;
  }

  const reloadCurrentNode = async () => {
    let node = getLastNode();
    if (!node || node.id === specialTreeNode.search.id) {
      return;
    }
    await loadNodeContent(node);
  }

  const clickBookmark = async (node: TreeNode, active?: boolean) => {
    if (node.isSeparator) return
    if (node.url) {
      //访问统计始终记录（供智能排序使用），enableFrequentlyUsedBookmarks 只控制常用书签入口显示
      updateFrequentlyUsedBookmarks(node);
      await createTab(node.url, active);
    } else {
      //不是根目录和搜索结果，PUSH进导航；从搜索结果进入目录时，用目标目录替换搜索态。
      if (getLastNode().id === specialTreeNode.search.id && node.id !== specialTreeNode.search.id) {
        data.navigator.splice(data.navigator.length - 1, 1, node);
        data.search = '';
      } else if (node.id !== data.navigator[0].id && getLastNode().id !== specialTreeNode.search.id) {
        data.navigator.push(node);
      }
      if (!await loadNodeContent(node)) {
        const index = data.navigator.findIndex(v => v.id === specialTreeNode.frequently.id)
        if (index !== -1) {
          data.navigator.splice(index, 1);
        }
        await clickLastNode();
        return;
      }
    }
  }
  const clickLastNode = async () => {
    try {
      if (data.navigator.length === 1) {
        await clickBookmark(data.navigator[0]);
      } else {
        await clickBookmark(data.navigator.pop() as TreeNode);
      }
    } catch (e) {
      console.error(e)
      //一般来讲为启动目录已被删除会触发
      data.navigator.splice(1);
      await clickLastNode();
    }
  }
  const back = async () => {
    if (data.navigator.length > 1) {
      data.navigator.pop();
    }
    await clickLastNode();
  }
  const navigatorTo = async (item: TreeNode) => {
    let idx = data.navigator.findIndex(value => value.id === item.id);
    if (idx !== -1) {
      data.navigator.splice(idx + 1);
      await clickLastNode();
    }
  }

  // 回到瀑布流整理首页：清空搜索态并裁掉根节点以外的导航层级
  const goOrganizerHome = () => {
    searchVersion++;
    lastSearchQuery = "";
    data.search = '';
    data.navigator.splice(1);
  }

  const cut = (node: TreeNode) => {
    if (selectStatus()) {
      cutNodes.length = 0;
      cutNodes.push(...data.selectNodes);
      data.selectNodes.length = 0;
    } else {
      if (cutNodes.length === 1 && cutNodes[0]?.id === node.id) {
        cutNodes.length = 0;
      } else {
        cutNodes.length = 0;
        cutNodes.push(node);
      }
    }
  }

  const paste = async (node: TreeNode) => {
    let treeIdx = data.bookmarkTree.findIndex(value => value.id === node.id);
    let idx = treeIdx !== -1 ? treeIdx : node.index ?? treeIdx;
    for (let cutNode of cutNodes) {
      await chrome.bookmarks.move(cutNode.id, {
        parentId: node.url ? node.parentId : node.id,
        index: node.url ? idx : undefined
      });
    }
    cutNodes.length = 0;
  }

  const updateNode = (node: TreeNode) => {
    for (let [k, v] of Object.entries(specialTreeNode)) {
      if (v.id === node.id) {
        return specialTreeNode[k as keyof typeof specialTreeNode];
      }
    }
    Object.assign(node, allBookmark[node.id] ?? {});
    return node;
  }

  const getLastNode = () => data.navigator[data.navigator.length - 1];

  const inSelectNodeIdx = (item: TreeNode) => data.selectNodes.findIndex(v => v.id === item.id);
  const isInSelectNode = (item: TreeNode) => inSelectNodeIdx(item) !== -1;
  const selectStatus = () => data.selectNodes.length > 0;
  const isInNavigator = (id: string) => data.navigator.some(v => v.id === id);

  return {
    updateNode,
    data,
    getLastNode,
    clickBookmark,
    getSpecialTreeNodeKey,
    specialTreeNode,
    isSpecialTreeNode,
    isInNavigator,
    back,
    navigatorTo,
    replaceTree,
    clickLastNode,
    cutNodes,
    isInSelectNode,
    cut,
    paste,
    inSelectNodeIdx,
    selectStatus,
    onSearch,
    searchNow: runSearch,
    closeSearch,
    goOrganizerHome
  }
}