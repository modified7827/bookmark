<script setup lang="ts">
import HomeCrumb from "@/view/shared/HomeCrumb.vue";
import DefaultLayout from "@/layout/DefaultLayout.vue";
import UiSwitch from "@/view/shared/UiSwitch.vue";
import UiNumber from "@/view/shared/UiNumber.vue";
import PageFrame from "@/view/shared/PageFrame.vue";
import {useSettingStore} from "@/store/settingStore";
import {FREQUENTLY_USED_BOOKMARKS_KEY} from "@/util/constants";
import {storageSet} from "@/util/storage";
import {computed, h, onActivated, onMounted, reactive, ref, watch} from "vue";
import {useI18n} from "vue-i18n";
//@ts-ignore
import fmt from "json-format"
import {useConfirmDialog} from "@/view/BookmarkList/components/dialog/useDialog";
import {resetOrganizerOrderState} from "@/util/bookmarkOrganizer";
import debounce from "debounce";
import {createTab, imageToBase64} from "@/util/appUtil";
import {ensureHostPermission} from "@/util/deadLinkScan";
import {downloadSkillPack} from "@/util/skillPack";
import {
  canUpdateShortcut,
  getActionShortcutStatus,
  shortcutFromEvent,
  updateActionShortcut,
  validateShortcut
} from "@/util/shortcut";

let {t, locale} = useI18n();
let settingStore = useSettingStore();
let dialog = useConfirmDialog();

let settingJson = computed(() => fmt(settingStore.$state, {
  type: 'space',
  size: 2
}))
const largeWindowMode = computed({
  get: () => settingStore.windowSizeMode === "large",
  set: value => {
    settingStore.windowSizeMode = value ? "large" : "standard";
  }
})
const layout = ref();
const currentVersion = chrome.runtime.getManifest().version;
// 更新记录：仅展示当前版本，读取包内打包的 changelog（离线可用，无网络权限）
const changelogHtml = ref("");
const renderChangelogMd = (md: string) => {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return md.split("\n").map(line => {
    const t2 = line.trim();
    if (!t2) return "";
    if (t2.startsWith("## ")) return `<h4>${esc(t2.slice(3))}</h4>`;
    if (t2.startsWith("- ")) return `<li>${esc(t2.slice(2))}</li>`;
    return `<p>${esc(t2)}</p>`;
  }).join("");
};
const loadChangelog = async () => {
  try {
    // 中文是基础文件，仅非中文语言先尝试本地化版本；404 在扩展内会 reject，必须 catch 兜底
    let res: Response | null = null;
    if (locale.value !== "zh") {
      res = await fetch(`changelogs/${currentVersion}.${locale.value}.md`).catch(() => null);
    }
    if (!res || !res.ok) res = await fetch(`changelogs/${currentVersion}.md`);
    if (res.ok) {
      changelogHtml.value = renderChangelogMd(await res.text());
    }
  } catch (e) {
    console.warn("changelog load failed", e);
  }
};
onMounted(loadChangelog);
// 语言切换实时重载对应语种的更新记录
watch(locale, loadChangelog);

const importSetting = () => {
  let v = ref('');
  dialog.create({
    title: t("importSetting"),
    content() {
      return h("textarea", {
        value: v.value,
        class: "ui-input text-left",
        rows: 5,
        style: "width:100%;resize:vertical",
        onInput(e: Event) {
          v.value = (e.target as HTMLTextAreaElement).value;
        }
      })
    },
    onOk() {
      try {
        const importedSetting = JSON.parse(v.value);
        Object.assign(settingStore.$state, importedSetting);
        delete (settingStore.$state as any).backLastPath;
        if (importedSetting.windowSizeMode === undefined && importedSetting.fixedWidth !== undefined) {
          settingStore.windowSizeMode = importedSetting.fixedWidth ? "large" : "standard";
        }
        delete (settingStore.$state as any).fixedWidth;
        layout.value.popMessage(t("importSettingSuccess"))
      } catch (e: any) {
        layout.value.popMessage(t("importSettingFail"))
      }
    }
  })
}

const openUrlMode = reactive([
  {
    value: "front",
    label: computed(() => t("settingLinkOpenModeFront"))
  },
  {
    value: 'back',
    label: computed(() => t("settingLinkOpenModeBackgroundWindow"))
  },
  {
    value: 'current',
    label: computed(() => t("settingLinkOpenModeCurrentPage"))
  }
])


const themeMode = reactive([
  {
    value: "auto",
    label: computed(() => t("auto"))
  },
  {
    value: "light",
    label: computed(() => t("light"))
  },
  {
    value: "dark",
    label: computed(() => t("dark"))
  },
])


const language = reactive([
  {
    value: "zh",
    label: t("settingLanguageZh")
  },
  {
    value: 'en',
    label: t("settingLanguageEn")
  }
])

const message = (s: string) => layout.value.popMessage(s);

// 快捷键设置：Chrome/Edge 仅能校验+引导手动设置，Firefox 可直接应用
const currentShortcut = ref("");
const shortcutConflict = ref(false);
const capturedShortcut = ref("");
const shortcutError = ref("");
const supportDirectUpdate = canUpdateShortcut();
// 录入模式：默认手动输入文本，不监听任何按键；用户显式点击"按键录入"后才捕获键位
const captureMode = ref(false);
const manualShortcutText = ref("");

const refreshShortcutStatus = async () => {
  const status = await getActionShortcutStatus();
  currentShortcut.value = status.shortcut;
  shortcutConflict.value = status.conflict;
}
// keep-alive 缓存下重进设置页要重读，否则用户改完快捷键回来看到的还是旧值
onMounted(() => {
  void refreshShortcutStatus();
})
onActivated(() => {
  void refreshShortcutStatus();
})

const validateInput = (text: string) => {
  if (!text) {
    capturedShortcut.value = "";
    shortcutError.value = "";
    return;
  }
  const result = validateShortcut(text);
  if (result.ok) {
    capturedShortcut.value = result.normalized!;
    shortcutError.value = "";
    return;
  }
  capturedShortcut.value = "";
  shortcutError.value = result.reason ?? "";
}

const captureShortcut = (event: KeyboardEvent) => {
  event.preventDefault();
  const text = shortcutFromEvent(event);
  if (!text) {
    return;
  }
  validateInput(text);
}

// 手动输入做 400ms 防抖校验，避免输入过程中的中间态误报错误
const validateManualDebounced = debounce(validateInput, 400);
const inputManualShortcut = (event: Event) => {
  const text = ((event.target as HTMLInputElement).value ?? "").trim();
  manualShortcutText.value = text;
  validateManualDebounced(text);
}

const toggleCaptureMode = () => {
  captureMode.value = !captureMode.value;
  manualShortcutText.value = "";
  capturedShortcut.value = "";
  shortcutError.value = "";
}

const shortcutErrorText = computed(() => {
  const keyMap: Record<string, string> = {
    "empty": "shortcutErrEmpty",
    "no-modifier": "shortcutErrNoModifier",
    "missing-key": "shortcutErrMissingKey",
    "ctrl-alt": "shortcutErrCtrlAlt",
    "bad-key": "shortcutErrBadKey",
    "browser-reserved": "shortcutErrBrowserReserved"
  };
  return t(keyMap[shortcutError.value] ?? "shortcutErrBadKey");
});

const applyShortcut = async () => {
  if (!capturedShortcut.value) {
    return;
  }
  try {
    await updateActionShortcut(capturedShortcut.value);
    message(t("shortcutApplySuccess"));
    capturedShortcut.value = "";
    await refreshShortcutStatus();
  } catch {
    message(t("shortcutApplyFail"));
  }
}

const openBrowserShortcutPage = () => {
  createTab("chrome://extensions/shortcuts", true);
}

//  destructive 类操作统一二次确认（重置顺序/清空统计同类）
const resetFrequentlyBookmark = () => {
  dialog.create({
    title: t("settingFrequentlyEmpty"),
    content: () => t("confirmClearFrequentlyMsg"),
    onOk() {
      storageSet(FREQUENTLY_USED_BOOKMARKS_KEY, []);
      message(t("settingFrequentlyEmptyMessage"));
    }
  });
}

const confirmResetOrganizerOrder = () => {
  dialog.create({
    title: t("organizerResetOrder"),
    content: () => t("confirmResetOrderMsg"),
    onOk() {
      resetOrganizerOrderState();
      message(t("organizerOrderReset"));
    }
  });
}

const fontList = ref([
  {
    label: computed(() => t('defaultFont')),
    value: "initial",
    style: {
      fontFamily: "initial"
    }
  }
]);

onMounted(() => {
  chrome.fontSettings?.getFontList((list) => {
    fontList.value.push(...list.map(v => ({
      label: v.displayName + " - " + v.fontId,
      value: v.fontId,
      style: {
        fontFamily: v.fontId
      }
    })))
  })
})

// AI 接口服务：设置存两份——pinia 走 localStorage 管界面持久化，
// chrome.storage.local["aiService"] 供 service worker 读取（SW 无法访问 localStorage）
const syncAiService = async () => {
  await chrome.storage.local.set({
    aiService: {
      enabled: settingStore.aiServiceEnabled,
      port: settingStore.aiServicePort || 24680,
      token: settingStore.aiServiceToken
    }
  });
};
onMounted(syncAiService);

// 随机化与一键复制（令牌/端口独立于开关状态持久化，关了再开不变）
const aiRandomToken = async () => {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  settingStore.aiServiceToken = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await syncAiService();
};
const aiRandomPort = async () => {
  settingStore.aiServicePort = 20000 + Math.floor(Math.random() * 40000);
  await syncAiService();
};
const LINKS = {
  store: "https://microsoftedge.microsoft.com/addons/detail/ldlncfjmkghdkcnlgpmhhngaodkadjfo",
  repo: "https://github.com/modified7827/bookmark",
  originRepo: "https://github.com/X-X-X-X-X-X-X-X-X-X-X-X-X/Bookmark",
  originStore: "https://microsoftedge.microsoft.com/addons/detail/bookmarks%E4%B9%A6%E7%AD%BE%E7%AE%A1%E7%90%86%E7%96%AF%E5%AD%90%E7%9A%84%E5%A4%A9%E7%A9%BA/gedhecaldmggohkefcllkmpnhojmabap",
};
const aiCopy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    message?.(t("aiServiceCopied"));
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    message?.(t("aiServiceCopied"));
  }
};
const aiCopyAll = () => {
  const port = settingStore.aiServicePort || 24680;
  aiCopy(`python server.py --port ${port} --token ${settingStore.aiServiceToken}
skill pack: http://127.0.0.1:${port}/skill.zip
token: ${settingStore.aiServiceToken}`);
};
const aiSkillUrl = computed(() => `http://127.0.0.1:${settingStore.aiServicePort || 24680}/skill.zip`);
// 包内嵌 zip 过不了商店审核：散装文件在 public/skill/，点击时前端现场拼 zip
const aiDownloadPack = async () => {
  try {
    await downloadSkillPack();
  } catch {
    message?.(t("aiServicePackFail"));
  }
};

const toggleAiService = async (v: boolean) => {
  if (v) {
    // 服务需要向 127.0.0.1 发请求，复用可选主机权限授权（与死链检测同一次授权）
    const granted = await ensureHostPermission();
    if (!granted) {
      settingStore.aiServiceEnabled = false;
      await syncAiService();
      return;
    }
  }
  await syncAiService();
};

const changeIcon = () => {
  let fileInput = document.createElement("input");
  fileInput.setAttribute("type", "file");
  fileInput.setAttribute("accept", ".jpg, .png");
  fileInput.click();
  fileInput.onchange = ev => {
    let file = fileInput.files![0];
    const reader = new FileReader();
    reader.onload = function (e) {
      imageToBase64(e.target!.result).then(r => {
        chrome.action.setIcon({
          path: r
        }).then(() => {
          message(t("success"))
        })
        chrome.storage.local.set({
          customIcon: r
        })
      })
    };
    reader.readAsDataURL(file);
  }
}

const resetIcon = () => {
  chrome.action.setIcon({path: "bookmark.png"}).then(() => message(t("success")));
  chrome.storage.local.set({
    customIcon: ""
  })
}



</script>

<template>
  <DefaultLayout ref="layout">
    <template #top>
      <div class="shell-page-title">
        <HomeCrumb :title="t('setting')" />
      </div>
    </template>
    <PageFrame>
    <div class="settings-page min-w-[9rem] px-2 py-2 w-full">
      <div class="py-2">
        <div class="mb-1">{{ t("communityTitle") }}</div>
        <p class="community-text">{{ t("communityText") }}</p>
        <div class="flex flex-wrap items-center gap-2 mb-1">
          <a class="ui-btn primary" :href="LINKS.store" target="_blank" rel="noopener">{{ t("communityRate") }}</a>
          <a class="ui-btn accent" href="mailto:bookmarkdev@outlook.com">{{ t("feedbackSendMail") }}</a>
          <a class="ui-btn" :href="LINKS.repo" target="_blank" rel="noopener">{{ t("communityRepo") }}</a>
        </div>
        <div class="flex items-center gap-2">
          <span style="font-size:12px">bookmarkdev@outlook.com</span>
          <button type="button" class="ui-btn ghost" @click="aiCopy('bookmarkdev@outlook.com')">{{ t("aiServiceCopy") }}</button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLanguage") }}</div>
        <div class="flex flex-wrap gap-1">
          <button v-for="d in language" :key="d.value" type="button" class="ui-chip"
            :class="{ active: settingStore.language === d.value }" @click="settingStore.language = d.value">{{ d.label }}</button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingColumnWidth") }}</div>
        <UiNumber v-model="settingStore.columnWidth" :min="2" :max="50" />
        <!--        <input type="range" class="ui-slider" :min="2" :max="50" v-model.number="settingStore.columnWidth" />-->
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("delaySearch") }}</div>
        <div class="flex items-center gap-2">
          <input type="range" class="ui-slider flex-1" :min="0" :max="2000" v-model.number="settingStore.delaySearch" />
          <UiNumber v-model="settingStore.delaySearch" :min="0" :max="2000" style="width:7rem" /><span class="ui-numunit">ms</span>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLayoutGap") }}</div>
        <UiNumber v-model="settingStore.layoutGap" :min="12" :max="30" :step="2" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFontSize") }}</div>
        <UiNumber v-model="settingStore.fontSize" :min="12" :max="30" :step="2" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("customFont") }}</div>
        <select class="ui-input" v-model="settingStore.fontFamily" style="width:100%">
          <option v-for="f in fontList" :key="f.value" :value="f.value" :style="f.style">{{ f.label }}</option>
        </select>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("themeMode") }}</div>
        <div class="flex flex-wrap gap-1">
          <button v-for="d in themeMode" :key="d.value" type="button" class="ui-chip"
            :class="{ active: settingStore.themeMode === d.value }" @click="settingStore.themeMode = d.value">{{ d.label }}</button>
        </div>
      </div>

      <div class="py-2">
        <div class="mb-1">{{ t("aiServiceSection") }}</div>
        <div class="flex items-center mb-1">
           <UiSwitch class="mr-2" :model-value="settingStore.aiServiceEnabled" @update:model-value="(v: boolean) => { settingStore.aiServiceEnabled = v; toggleAiService(v); }" :checked-text="t('swAiServiceSectionOn')" :unchecked-text="t('swAiServiceSectionOff')" />
        </div>
        <template v-if="settingStore.aiServiceEnabled">
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServicePort") }}</span>
            <UiNumber v-model="settingStore.aiServicePort" :min="1024" :max="65535" @blur="syncAiService" style="width:7rem" />
            <button type="button" class="ui-btn ghost" @click="aiRandomPort">{{ t("aiServiceRandom") }}</button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceToken") }}</span>
            <code class="ai-skill-url flex-1">{{ settingStore.aiServiceToken || t("aiServiceNoToken") }}</code>
            <button type="button" class="ui-btn ghost" @click="aiRandomToken">{{ t("aiServiceRandom") }}</button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceStartCmd") }}</span>
            <code class="ai-skill-url flex-1">python server.py --port {{ settingStore.aiServicePort || 24680 }} --token {{ settingStore.aiServiceToken || "…" }}</code>

          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceSkillUrl") }}</span>
            <code class="ai-skill-url">{{ aiSkillUrl }}</code>
            <button type="button" class="ui-btn ghost" @click="aiCopy(aiSkillUrl)">{{ t("aiServiceCopy") }}</button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <button type="button" class="ui-btn accent" @click="aiCopyAll">{{ t("aiServiceCopyAll") }}</button>
            <button type="button" class="ui-btn" @click="aiDownloadPack">{{ t("aiServiceDownloadPack") }}</button>
          </div>
          <div class="ai-service-hint">{{ t("aiServiceHint", { port: settingStore.aiServicePort || 24680 }) }}</div>
        </template>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingEnableAnimation") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.enableAnimation" :checked-text="t('swSettingEnableAnimationOn')" :unchecked-text="t('swSettingEnableAnimationOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFixedHeight") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.fixedHeight" :checked-text="t('swSettingFixedHeightOn')" :unchecked-text="t('swSettingFixedHeightOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingWindowSizeMode") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="largeWindowMode" :checked-text="t('swSettingWindowSizeModeOn')" :unchecked-text="t('swSettingWindowSizeModeOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShortcut") }}</div>
        <div class="shortcut-current mb-1">
          <span>{{ t("shortcutCurrent") }}</span>
          <code v-if="currentShortcut" class="shortcut-code">{{ currentShortcut }}</code>
          <span v-else class="shortcut-warning">{{ t("shortcutUnassigned") }}</span>
        </div>
        <div v-if="shortcutConflict" class="shortcut-warning mb-1">{{ t("shortcutConflictTip") }}</div>
        <div class="flex items-center gap-2 mb-1">
          <input class="ui-input shortcut-capture" type="text"
                 :readonly="captureMode"
                 :value="captureMode ? capturedShortcut : manualShortcutText"
                 :placeholder="captureMode ? t('shortcutCapturePlaceholder') : t('shortcutManualPlaceholder')"
                 @keydown="captureMode ? captureShortcut($event) : undefined"
                 @input="captureMode ? undefined : inputManualShortcut($event)" />
          <button type="button" class="ui-btn" @click="toggleCaptureMode">
            {{ captureMode ? t("shortcutManualMode") : t("shortcutCaptureMode") }}
          </button>
          <button type="button" class="ui-btn" v-if="supportDirectUpdate" @click="applyShortcut" :disabled="!capturedShortcut">
            {{ t("shortcutApply") }}
          </button>
          <button type="button" class="ui-btn" @click="openBrowserShortcutPage">
            {{ t("shortcutOpenBrowserSettings") }}
          </button>
        </div>
        <div v-if="shortcutError" class="shortcut-warning">{{ shortcutErrorText }}</div>
        <div v-else-if="capturedShortcut && !supportDirectUpdate" class="shortcut-hint">{{ t("shortcutManualHint") }}</div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowTopUsedCard") }}</div>
        <UiSwitch  v-model="settingStore.organizerShowTopUsedCard" :checked-text="t('swSettingShowTopUsedCardOn')" :unchecked-text="t('swSettingShowTopUsedCardOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowRecentCard") }}</div>
        <UiSwitch  v-model="settingStore.organizerShowRecentCard" :checked-text="t('swSettingShowRecentCardOn')" :unchecked-text="t('swSettingShowRecentCardOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOrganizerSortFrequency") }}</div>
        <UiSwitch  v-model="settingStore.organizerSortByFrequency" :checked-text="t('swSettingOrganizerSortFrequencyOn')" :unchecked-text="t('swSettingOrganizerSortFrequencyOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOrganizerSortRecent") }}</div>
        <UiSwitch  v-model="settingStore.organizerSortByRecent" :checked-text="t('swSettingOrganizerSortRecentOn')" :unchecked-text="t('swSettingOrganizerSortRecentOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingRecycleBinBadge") }}</div>
        <UiSwitch  v-model="settingStore.showRecycleBinBadge" :checked-text="t('swSettingRecycleBinBadgeOn')" :unchecked-text="t('swSettingRecycleBinBadgeOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowWorkspace") }}</div>
        <UiSwitch  v-model="settingStore.showWorkspaceGroups" :checked-text="t('swSettingShowWorkspaceOn')" :unchecked-text="t('swSettingShowWorkspaceOff')" />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("hiddenScrollbar") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.hiddenScrollBar" :checked-text="t('swHiddenScrollbarOn')" :unchecked-text="t('swHiddenScrollbarOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("rightClickMenu") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.rightClickMenu" :checked-text="t('swRightClickMenuOn')" :unchecked-text="t('swRightClickMenuOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFrequently") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.enableFrequentlyUsedBookmarks" :checked-text="t('swSettingFrequentlyOn')" :unchecked-text="t('swSettingFrequentlyOff')" />
          <button type="button" class="ui-btn danger" @click="resetFrequentlyBookmark">
            {{ t("settingFrequentlyEmpty") }}
          </button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOrganizerOrder") }}</div>
        <div class="flex items-center">
          <button type="button" class="ui-btn danger" @click="confirmResetOrganizerOrder">
            {{ t("organizerResetOrder") }}
          </button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingMiddleMouse") }}</div>
        <div class="flex items-center">
          <UiSwitch class="mr-2" v-model="settingStore.middleMouseBackgroundOpen" :checked-text="t('swSettingMiddleMouseOn')" :unchecked-text="t('swSettingMiddleMouseOff')" />
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingDialogLayout") }}</div>
        <div class="flex flex-wrap gap-1">
          <button type="button" class="ui-chip" :class="{ active: settingStore.dialogLayout === 'win' }"
            @click="settingStore.dialogLayout = 'win'">{{ t('dialogLayoutWin') }}</button>
          <button type="button" class="ui-chip" :class="{ active: settingStore.dialogLayout === 'mac' }"
            @click="settingStore.dialogLayout = 'mac'">{{ t('dialogLayoutMac') }}</button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLinkOpenMode") }}</div>
        <div class="flex flex-wrap gap-1">
          <button v-for="d in openUrlMode" :key="d.value" type="button" class="ui-chip"
            :class="{ active: settingStore.openUrlMode === d.value }" @click="settingStore.openUrlMode = d.value">{{ d.label }}</button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOther") }}</div>
        <div class="flex items-center gap-2 flex-wrap">
          <button type="button" class="ui-btn" @click="settingStore.$reset()">
            {{ t("settingOtherReset") }}
          </button>
          <button type="button" class="ui-btn" @click="importSetting">
            {{ t("importSetting") }}
          </button>
          <button type="button" class="ui-btn" @click="changeIcon">
            {{ t("settingOtherIconSet") }}
          </button>
          <button type="button" class="ui-btn" @click="resetIcon">
            {{ t("settingOtherIconReset") }}
          </button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("currentSettingJson") }}</div>
        <textarea readonly :value="settingJson" rows="5" class="ui-input" style="width:100%;resize:vertical"></textarea>
      </div>
      <div class="py-1 changelog-section" v-if="changelogHtml">
        <div class="mb-1 flex items-center gap-2">
          <span>{{ t("settingChangelog") }}</span>
          <a class="changelog-all-link" href="https://github.com/modified7827/bookmark/tree/main/public/changelogs"
             target="_blank" rel="noreferrer">{{ t("changelogViewAll") }} →</a>
        </div>
        <div class="changelog-entry">
          <div class="changelog-version">v{{ currentVersion }}</div>
          <div class="changelog-body" v-html="changelogHtml"></div>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("thanksTitle") }}</div>
        <p class="community-text">{{ t("thanksText") }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <a class="ui-btn" :href="LINKS.originRepo" target="_blank" rel="noopener">{{ t("thanksRepo") }}</a>
          <a class="ui-btn" :href="LINKS.originStore" target="_blank" rel="noopener">{{ t("thanksStore") }}</a>
        </div>
      </div>
      <div class="py-1 text-gray-500 text-center text-xs">
        version {{ currentVersion }}
      </div>
    </div>
    </PageFrame>
  </DefaultLayout>
</template>

<style src="./bookmarkSetting.css">/* 单选组：圆点+文字经典样式，选项间固定 gap（12px），不随行宽变化 */
.settings-page :deep(.n-radio-group) {
  display: flex !important;
  flex-wrap: wrap;
  gap: 12px;
}
.changelog-all-link {
  font-size: 11px;
  color: var(--accent-color);
  text-decoration: none;
}

.changelog-all-link:hover {
  text-decoration: underline;
}

.ai-skill-url {
  font-size: 10px;
  color: var(--accent-color);
  word-break: break-all;
}
.ai-service-hint {
  font-size: 10px;
  line-height: 1.5;
  color: var(--muted-text-color);
}

</style>
