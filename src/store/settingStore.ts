import {defineStore} from "pinia";

export let useSettingStore = defineStore("settingStore", {
    state() {
        return {
            columnWidth: 13,
            displayMode: "h",
            openUrlMode: "front",
            hoverEnterFolderMs: 0,
            language: "zh",
            showWorkspaceGroups: false,
            enableFrequentlyUsedBookmarks: true,
            enableSmoothScroll: true,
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
            organizerSortByFrequency: true,
            organizerSortByRecent: true,
            recycleBinAutoPurge: false,
            recycleBinPurgeDays: 30,
            version: ""
        }
    }
});



