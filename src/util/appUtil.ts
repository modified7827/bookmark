import { i18n } from "@/i18n/i18n";
import { useSettingStore } from "@/store/settingStore";
import { PROVIDE_APP_DATA_KEY, SETTING_DATA_KEY } from "@/util/constants";
import { storageGet, storageSet } from "@/util/storage";
import { type App, reactive, ref, toRefs, watch } from "vue";
import type { AppData } from "../../types";

// 计数展示封顶：拥挤的胶囊/徽标里三位数会撑破布局，99 以上统一显示 99+
export const capCount = (n: number) => (n > 99 ? "99+" : String(n));

export const isFirefox = async () => {
  //@ts-ignore
  let browserInfo = await chrome.runtime.getBrowserInfo?.()
  return browserInfo?.name?.toLowerCase?.() === "firefox"
}

export const registerMouseRightClickEvent = () => {
  window.oncontextmenu = function (e) {
    e.preventDefault();
  }
}

export const initStore = () => {
  let settingStore = useSettingStore();
  let localSetting = storageGet(SETTING_DATA_KEY);
  if (localSetting) {
    Object.assign(settingStore.$state, localSetting);
    delete (settingStore.$state as any).backLastPath;
    if (localSetting.windowSizeMode === undefined) {
      settingStore.windowSizeMode = localSetting.fixedWidth ? "large" : "standard";
    }
    delete (settingStore.$state as any).fixedWidth;
    delete (settingStore.$state as any).displayMode;
    delete (settingStore.$state as any).enableSmoothScroll;
  }
  //如果状态变更，存储到LocalStorage
  settingStore.$subscribe((mutation, state) => {
    storageSet(SETTING_DATA_KEY, state);
  })
  // displayMode（横/纵）已移除：列表固定纵向，横向滚轮劫持一并废弃
  let { layoutGap, fontSize, fontFamily, hiddenScrollBar, themeMode, windowSizeMode } = toRefs(settingStore);
  let html = document.querySelector("html")!;
  watch(windowSizeMode, value => {
    html.dataset.windowSizeMode = value;
  }, { immediate: true })
  watch(layoutGap, value => {
    html.style.fontSize = value + "px";
  }, { immediate: true })
  watch(fontSize, value => {
    document.body.style.fontSize = value + "px";
  }, { immediate: true })

  watch(fontFamily, value => {
    document.body.style.fontFamily = value || "initial";
  }, { immediate: true })
  watch(hiddenScrollBar, value => {
    if (value) {
      html.classList.add("noScrollBar");
    } else {
      html.classList.remove("noScrollBar");
    }
  }, { immediate: true });

  watch([themeMode, osThemeRef], () => {
    initTheme();
  }, { immediate: true })

  if (settingStore.version === "") {
    isFirefox().then(res => {
      if (res) {
        // 首次安装禁用动画
        settingStore.enableAnimation = false
      }
    })
  }
}

export const resizeWidthContainer = (w?: string, h?: string) => {
  return new Promise((resolve, reject) => {
    let settingStore = useSettingStore();
    setTimeout(() => {
      // 默认宽高由 CSS 按 data-window-size-mode 全局固定（标准 520x600 / 大窗口 800x600），
      // 此处不再写内联尺寸：各页面独立 DefaultLayout 实例在路由切换时会丢弃内联样式，
      // 写入反而造成尺寸随内容塌缩。仅保留显式参数场景（右键菜单/弹窗保底高度）。
      let widthContainer = document.getElementById("widthContainer");
      if (widthContainer && w) {
        widthContainer.style.width = w;
      }
      if (widthContainer && h) {
        widthContainer.style.height = h;
      }
      setTimeout(resolve, 0);
    }, 0)
  })
}

export const resizeMinHeight = (h: number) => {
  let widthContainer = document.getElementById("widthContainer");
  let wh = widthContainer?.scrollHeight ?? 0;
  if (wh < h) {
    resizeWidthContainer(undefined, h + "px");
  }
}


export const createTab = async (url: string, active?: boolean) => {
  let settingStore = useSettingStore();
  // 未显式指定时按用户配置的默认打开方式：current=当前页，front/back=新标签页前台/后台
  if (active === undefined && settingStore.openUrlMode === "current") {
    let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.update(tab.id, { active: true, url });
      return;
    }
  }
  await chrome.tabs.create({
    active: active ?? settingStore.openUrlMode !== "back",
    url,
  })
}
export const initI18n = () => {
  let settingStore = useSettingStore();
  let { language } = toRefs(settingStore);
  watch(language, (i: any) => {
    i18n.global.locale.value = i;
  }, {
    immediate: true
  });
}

export const some = (...args: boolean[]) => args.some(v => v);
export const every = (...args: boolean[]) => args.every(v => v);

// 原生 matchMedia 实现的 OS 主题响应式单例（替代 naive-ui useOsTheme）
const osDarkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
const osThemeRef = ref<"dark" | "light">(osDarkQuery?.matches ? "dark" : "light");
osDarkQuery?.addEventListener?.("change", (e) => {
  osThemeRef.value = e.matches ? "dark" : "light";
});

export const getSystemTheme = () => {
  let settingStore = useSettingStore();
    let darkMode = false;
  if (settingStore.themeMode === "auto" && osThemeRef.value === "dark") {
    darkMode = true;
  }
  if (settingStore.themeMode === "dark") {
    darkMode = true;
  }
  return darkMode ? "dark" : "light";
}

export const initTheme = () => {
  let systemTheme = getSystemTheme();
  if (systemTheme === "dark") {
    document.querySelector("html")!.classList.add("dark");
  } else {
    document.querySelector("html")!.classList.remove("dark");
  }
}

export const fixBrowserZoom = async () => {
  let z = await chrome.tabs.getZoomSettings();
  let currentZoom = 1 / (z.defaultZoomFactor ?? 1);
  if (currentZoom !== 1) {
    //@ts-ignore
    document.querySelector("html")!.style.zoom = currentZoom;
  }
}

export const imageToBase64 = async (src: any): Promise<string> => {
  return await new Promise(resolve => {
    let image = new Image();
    image.src = src;
    image.onload = ev => {
      const canvas = document.createElement('canvas');
      let size = 128;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0, size, size);
      resolve(canvas.toDataURL("image/png"));
    }
  })
}

export const myScrollTo = (x: number, y?: number, behavior: ScrollBehavior = "smooth") => {
  if (x !== undefined) {
    window.scrollTo({
      left: x,
      behavior
    });
  }
  if (y !== undefined) {
    let sortList = document.querySelector("#sortList")! as HTMLElement;
    sortList.scrollTo({
      top: y - sortList.offsetTop,
      behavior
    })
  }
}

export const initAppData = (app: App) => {
  let data = reactive<AppData>({
    bookmarkTree: [],
    navigator: [],
    selectNodes: [],
    init: false,
    search: "",
    searchActiveIndex: 0
  })
  app.provide(PROVIDE_APP_DATA_KEY, data);
}