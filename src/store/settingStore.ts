import {defineStore} from "pinia";

export let useSettingStore = defineStore("settingStore", {
    state() {
        return {
            columnWidth: 13,
            openUrlMode: "front",
            language: "zh",
            showWorkspaceGroups: false,
            enableFrequentlyUsedBookmarks: true,
            enableAnimation: true,
            layoutGap: 16,
            fontSize: 14,
            fontFamily: "initial",
            fixedHeight: false,
            middleMouseBackgroundOpen: false,
            hiddenScrollBar: false,
            rightClickMenu: true,
            delaySearch: 700,
            themeMode: "auto",
            windowSizeMode: "large",
            organizerShowTopUsedCard: true,
            organizerShowRecentCard: true,
            organizerSortByFrequency: true,
            organizerSortByRecent: true,
            showRecycleBinBadge: true,
            organizerHintDismissed: false,
            version: "",
            // AI 接口服务（本地桥接）：默认关闭；令牌与桥接 .bridge-token 配对
            dialogLayout: "win",
            aiServiceEnabled: false,
            aiServicePort: 24680,
            aiServiceToken: ""
        }
    }
});



