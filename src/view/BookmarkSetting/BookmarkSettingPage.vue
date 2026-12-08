<script setup lang="ts">
import DefaultLayout from "@/layout/DefaultLayout.vue";
import {LeftOutlined} from "@ant-design/icons-vue";
import {useRouter} from "vue-router";
import {NButton, NInput, NInputNumber, NRadio, NRadioGroup, NSelect, NSlider, NSwitch} from "naive-ui";
import {useSettingStore} from "@/store/settingStore";
import {FREQUENTLY_USED_BOOKMARKS_KEY} from "@/util/constants";
import {storageSet} from "@/util/storage";
import {computed, h, onActivated, onMounted, reactive, ref, watch} from "vue";
import {useI18n} from "vue-i18n";
import {contentMaxHeightAndWidth} from "@/util/style";
//@ts-ignore
import fmt from "json-format"
import {useConfirmDialog} from "@/view/BookmarkList/components/dialog/useDialog";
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
let router = useRouter();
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
      return h(NInput, {
        type: "textarea",
        value: v.value,
        class: "text-left",
        rows: 5,
        onUpdateValue(val) {
          v.value = val;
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

const resetFrequentlyBookmark = () => {
  storageSet(FREQUENTLY_USED_BOOKMARKS_KEY, []);
  message(t("settingFrequentlyEmptyMessage"));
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


const links = reactive([
  {
    title: "Github",
    url: "https://github.com/modified7827/bookmark"
  },
  {
    title: "原作者",
    url: "https://github.com/X-X-X-X-X-X-X-X-X-X-X-X-X"
  },
])

</script>

<template>
  <DefaultLayout ref="layout">
    <template #top>
      <div class="settings-topbar font-bold flex items-center h-full">
        <span class="settings-title-dot"></span>
        <span>{{ t('setting') }}</span>
      </div>
    </template>
    <div class="settings-page min-w-[9rem] px-2 py-2 overflow-auto w-full"
         :style="[contentMaxHeightAndWidth]">
      <div class="py-2">
        <div class="mb-1">{{ t("feedback") }}</div>
        <div class="flex items-center gap-2">
          <span style="font-size:13px">bookmarkdev@outlook.com</span>
          <n-button size="tiny" type="primary" secondary tag="a" href="mailto:bookmarkdev@outlook.com">{{ t("feedbackSendMail") }}</n-button>
          <n-button size="tiny" quaternary @click="aiCopy('bookmarkdev@outlook.com')">{{ t("aiServiceCopy") }}</n-button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLanguage") }}</div>
        <n-radio-group size="small" v-model:value="settingStore.language"
        >
          <n-radio
              size="small"
              v-for="d in language"
              :key="d.value"
              :value="d.value"
              :label="d.label"
          />
        </n-radio-group>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingColumnWidth") }}</div>
        <n-input-number v-model:value="settingStore.columnWidth" :min="2" :max="50"
                        size="small"/>
        <!--        <n-slider :min="2" :max="50" v-model:value="settingStore.columnWidth"></n-slider>-->
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingHoverEnter") }}</div>
        <div class="flex items-center gap-2">
          <n-slider class="flex-1" :min="0" :max="5000" :format-tooltip="value => value + 'ms'"
                    v-model:value="settingStore.hoverEnterFolderMs"></n-slider>
          <n-input-number v-model:value="settingStore.hoverEnterFolderMs" :min="0" :max="5000"
                          size="small" style="width:7rem" :show-button="false">
            <template #suffix>ms</template>
          </n-input-number>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("delaySearch") }}</div>
        <div class="flex items-center gap-2">
          <n-slider class="flex-1" :min="0" :max="2000" :format-tooltip="value => value + 'ms'"
                    v-model:value="settingStore.delaySearch"></n-slider>
          <n-input-number v-model:value="settingStore.delaySearch" :min="0" :max="2000"
                          size="small" style="width:7rem" :show-button="false">
            <template #suffix>ms</template>
          </n-input-number>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLayoutGap") }}</div>
        <n-input-number v-model:value="settingStore.layoutGap" :step="2" :min="12" :max="30"
                        size="small"/>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFontSize") }}</div>
        <n-input-number v-model:value="settingStore.fontSize" :step="2" :min="12" :max="30"
                        size="small"/>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("customFont") }}</div>
        <n-select :options="fontList" size="small" v-model:value="settingStore.fontFamily"></n-select>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("themeMode") }}</div>
        <n-radio-group size="small" v-model:value="settingStore.themeMode">
          <n-radio
              size="small"
              v-for="d in themeMode"
              :key="d.value"
              :value="d.value"
              :label="d.label"
          />
        </n-radio-group>
      </div>

      <div class="py-2">
        <div class="mb-1">{{ t("aiServiceSection") }}</div>
        <div class="flex items-center mb-1">
          <n-switch class="mr-2" size="large" :value="settingStore.aiServiceEnabled"
                    @update:value="(v: boolean) => { settingStore.aiServiceEnabled = v; toggleAiService(v); }">
            <template #checked>{{ t("enable") }}</template>
            <template #unchecked>{{ t("disable") }}</template>
          </n-switch>
        </div>
        <template v-if="settingStore.aiServiceEnabled">
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServicePort") }}</span>
            <n-input-number v-model:value="settingStore.aiServicePort" :min="1024" :max="65535" size="small" style="width:7rem" @blur="syncAiService" />
            <n-button size="tiny" quaternary @click="aiRandomPort">{{ t("aiServiceRandom") }}</n-button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceToken") }}</span>
            <code class="ai-skill-url flex-1">{{ settingStore.aiServiceToken || t("aiServiceNoToken") }}</code>
            <n-button size="tiny" quaternary @click="aiRandomToken">{{ t("aiServiceRandom") }}</n-button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceStartCmd") }}</span>
            <code class="ai-skill-url flex-1">python server.py --port {{ settingStore.aiServicePort || 24680 }} --token {{ settingStore.aiServiceToken || "…" }}</code>

          </div>
          <div class="flex items-center gap-2 mb-1">
            <span>{{ t("aiServiceSkillUrl") }}</span>
            <code class="ai-skill-url">{{ aiSkillUrl }}</code>
            <n-button size="tiny" quaternary @click="aiCopy(aiSkillUrl)">{{ t("aiServiceCopy") }}</n-button>
          </div>
          <div class="flex items-center gap-2 mb-1">
            <n-button size="small" type="primary" ghost @click="aiCopyAll">{{ t("aiServiceCopyAll") }}</n-button>
            <n-button size="small" ghost @click="aiDownloadPack">{{ t("aiServiceDownloadPack") }}</n-button>
          </div>
          <div class="ai-service-hint">{{ t("aiServiceHint", { port: settingStore.aiServicePort || 24680 }) }}</div>
        </template>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingEnableAnimation") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.enableAnimation">
            <template #checked>
              {{ t("enable") }}
            </template>
            <template #unchecked>
              {{ t("disable") }}
            </template>
          </n-switch>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFixedHeight") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.fixedHeight">
            <template #checked>
              {{ t("enable") }}
            </template>
            <template #unchecked>
              {{ t("disable") }}
            </template>
          </n-switch>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingWindowSizeMode") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="largeWindowMode">
            <template #checked>
              {{ t("windowSizeLarge") }}
            </template>
            <template #unchecked>
              {{ t("windowSizeStandard") }}
            </template>
          </n-switch>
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
          <input class="shortcut-capture" type="text"
                 :readonly="captureMode"
                 :value="captureMode ? capturedShortcut : manualShortcutText"
                 :placeholder="captureMode ? t('shortcutCapturePlaceholder') : t('shortcutManualPlaceholder')"
                 @keydown="captureMode ? captureShortcut($event) : undefined"
                 @input="captureMode ? undefined : inputManualShortcut($event)" />
          <n-button size="small" ghost @click="toggleCaptureMode">
            {{ captureMode ? t("shortcutManualMode") : t("shortcutCaptureMode") }}
          </n-button>
          <n-button v-if="supportDirectUpdate" size="small" ghost :disabled="!capturedShortcut" @click="applyShortcut">
            {{ t("shortcutApply") }}
          </n-button>
          <n-button size="small" ghost @click="openBrowserShortcutPage">
            {{ t("shortcutOpenBrowserSettings") }}
          </n-button>
        </div>
        <div v-if="shortcutError" class="shortcut-warning">{{ shortcutErrorText }}</div>
        <div v-else-if="capturedShortcut && !supportDirectUpdate" class="shortcut-hint">{{ t("shortcutManualHint") }}</div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowTopUsedCard") }}</div>
        <n-switch size="large" v-model:value="settingStore.organizerShowTopUsedCard">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowRecentCard") }}</div>
        <n-switch size="large" v-model:value="settingStore.organizerShowRecentCard">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOrganizerSortFrequency") }}</div>
        <n-switch size="large" v-model:value="settingStore.organizerSortByFrequency">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOrganizerSortRecent") }}</div>
        <n-switch size="large" v-model:value="settingStore.organizerSortByRecent">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingRecycleBinBadge") }}</div>
        <n-switch size="large" v-model:value="settingStore.showRecycleBinBadge">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingShowWorkspace") }}</div>
        <n-switch size="large" v-model:value="settingStore.showWorkspaceGroups">
          <template #checked>{{ t("enable") }}</template>
          <template #unchecked>{{ t("disable") }}</template>
        </n-switch>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("hiddenScrollbar") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.hiddenScrollBar">
            <template #checked>
              {{ t("enable") }}
            </template>
            <template #unchecked>
              {{ t("disable") }}
            </template>
          </n-switch>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("rightClickMenu") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.rightClickMenu">
            <template #checked>
              {{ t("enable") }}
            </template>
            <template #unchecked>
              {{ t("disable") }}
            </template>
          </n-switch>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingFrequently") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.enableFrequentlyUsedBookmarks">
            <template #checked>
              {{ t("enable") }}
            </template>
            <template #unchecked>
              {{ t("disable") }}
            </template>
          </n-switch>
          <n-button @click="resetFrequentlyBookmark" type="warning"
                    size="small" ghost>
            {{ t("settingFrequentlyEmpty") }}
          </n-button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingMiddleMouse") }}</div>
        <div class="flex items-center">
          <n-switch class="mr-2" size="large" v-model:value="settingStore.middleMouseBackgroundOpen">
            <template #checked>
              {{ t("menuBackgroundOpen") }}
            </template>
            <template #unchecked>
              {{ t("settingNo") }}
            </template>
          </n-switch>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingDialogLayout") }}</div>
        <n-radio-group size="small" v-model:value="settingStore.dialogLayout">
          <n-radio size="small" value="win" :label="t('dialogLayoutWin')" />
          <n-radio size="small" value="mac" :label="t('dialogLayoutMac')" />
        </n-radio-group>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingLinkOpenMode") }}</div>
        <n-radio-group size="small"
                       v-model:value="settingStore.openUrlMode">
          <n-radio
              size="small"
              v-for="d in openUrlMode"
              :key="d.value"
              :value="d.value"
              :label="d.label"
          />
        </n-radio-group>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("settingOther") }}</div>
        <div class="flex items-center gap-2 flex-wrap">
          <n-button @click="settingStore.$reset()" size="small" ghost>
            {{ t("settingOtherReset") }}
          </n-button>
          <n-button @click="importSetting" size="small" ghost>
            {{ t("importSetting") }}
          </n-button>
          <n-button size="small" ghost @click="changeIcon">
            {{ t("settingOtherIconSet") }}
          </n-button>
          <n-button size="small" ghost @click="resetIcon">
            {{ t("settingOtherIconReset") }}
          </n-button>
        </div>
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("currentSettingJson") }}</div>
        <n-input
            readonly
            :value="settingJson"
            type="textarea"
            rows="5"
        />
      </div>
      <div class="py-2">
        <div class="mb-1">{{ t("links") }}</div>
        <div class="flex gap-2">
          <a class="cursor-pointer border-b-2  border-black dark:border-white hover:opacity-100 opacity-50"
             v-for="link in links" @click="createTab(link.url, true)">{{
              link.title
            }}</a>
        </div>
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
      <div class="py-1 text-gray-500 text-center text-xs">
        version {{ currentVersion }}
      </div>
    </div>
    <template #bottom>
      <div class="settings-bottom flex items-center h-full">
        <div class="settings-back flex justify-center items-center cursor-pointer"
             @click="router.back()">
          <Component :is="LeftOutlined"></Component>
          <span>{{ t('back') }}</span>
        </div>
      </div>
    </template>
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
