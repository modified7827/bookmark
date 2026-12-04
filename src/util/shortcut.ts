// 快捷键工具：按键捕获格式化、合法性校验、浏览器内置快捷键冲突检测。
// 注意：Chrome/Edge 不支持编程方式修改扩展快捷键（commands.update 仅 Firefox 可用），
// 因此 Chromium 系只能校验+引导用户到 chrome://extensions/shortcuts 手动设置。

// 浏览器内置/系统保留快捷键（规范化后，全大写比较）。
// 这些组合浏览器永远优先响应，扩展设置了也无效。
const BROWSER_RESERVED = new Set([
  // 标签/窗口管理
  "CTRL+T", "CTRL+N", "CTRL+W", "CTRL+SHIFT+T", "CTRL+SHIFT+N", "CTRL+SHIFT+W",
  "CTRL+TAB", "CTRL+SHIFT+TAB", "CTRL+PAGEUP", "CTRL+PAGEDOWN",
  // 导航与地址栏
  "CTRL+L", "ALT+LEFT", "ALT+RIGHT", "CTRL+R", "CTRL+SHIFT+R",
  // 书签与历史（Ctrl+Shift+O 是 Chrome 书签管理器，尤其要避免误导用户）
  "CTRL+D", "CTRL+SHIFT+D", "CTRL+SHIFT+B", "CTRL+SHIFT+O", "CTRL+H", "CTRL+J",
  // 页面操作
  "CTRL+P", "CTRL+S", "CTRL+U", "CTRL+F", "CTRL+G", "CTRL+SHIFT+G",
  // 开发者工具与系统
  "CTRL+SHIFT+I", "CTRL+SHIFT+J", "CTRL+SHIFT+DELETE", "CTRL+SHIFT+M",
  "ALT+HOME", "CTRL+HOME", "CTRL+END"
]);

const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift"] as const;

type ParsedShortcut = {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
};

export type ShortcutValidation = {
  ok: boolean;
  reason?: "empty" | "no-modifier" | "missing-key" | "ctrl-alt" | "bad-key" | "browser-reserved";
  normalized?: string;
};

const KEY_ALIAS: Record<string, string> = {
  " ": "Space",
  "SPACE": "Space",
  "SPACEBAR": "Space",
  "ARROWUP": "Up",
  "ARROWDOWN": "Down",
  "ARROWLEFT": "Left",
  "ARROWRIGHT": "Right",
  "ESC": "Escape",
  "DEL": "Delete",
  ",": "Comma",
  ".": "Period"
};

const VALID_SPECIAL_KEYS = new Set([
  "Comma", "Period", "Home", "End", "PageUp", "PageDown", "Space", "Insert", "Delete",
  "Up", "Down", "Left", "Right",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
  "MediaNextTrack", "MediaPlayPause", "MediaPrevTrack", "MediaStop"
]);

// 把单个按键名规范成 Chrome commands 接受的写法；非法返回空串
const normalizeKeyName = (raw: string) => {
  if (!raw) {
    return "";
  }
  const alias = KEY_ALIAS[raw] ?? KEY_ALIAS[raw.toUpperCase()];
  if (alias) {
    return alias;
  }
  if (/^[a-zA-Z0-9]$/.test(raw)) {
    return raw.toUpperCase();
  }
  const upper = raw.toUpperCase();
  if (/^F([1-9]|1[0-2])$/.test(upper)) {
    return upper;
  }
  for (const key of VALID_SPECIAL_KEYS) {
    if (key.toUpperCase() === upper) {
      return key;
    }
  }
  return "";
};

const normalize = (parts: ParsedShortcut) => {
  const mods = MODIFIER_ORDER.filter(mod => parts[mod.toLowerCase() as "ctrl" | "alt" | "shift"]);
  return [...mods, parts.key].join("+");
};

// 校验并规范化快捷键字符串（如 "ctrl+shift+y"）；浏览器保留组合会标为 browser-reserved
export const validateShortcut = (shortcut: string): ShortcutValidation => {
  const rawParts = shortcut.split("+").map(part => part.trim()).filter(Boolean);
  if (!rawParts.length) {
    return { ok: false, reason: "empty" };
  }
  const parsed: ParsedShortcut = { ctrl: false, alt: false, shift: false, key: "" };
  for (const part of rawParts) {
    const lower = part.toLowerCase();
    if (lower === "ctrl" || lower === "control" || lower === "command" || lower === "macctrl" || lower === "meta") {
      parsed.ctrl = true;
    } else if (lower === "alt" || lower === "option") {
      parsed.alt = true;
    } else if (lower === "shift") {
      parsed.shift = true;
    } else if (!parsed.key) {
      const key = normalizeKeyName(part);
      if (!key) {
        return { ok: false, reason: "bad-key" };
      }
      parsed.key = key;
    } else {
      return { ok: false, reason: "bad-key" };
    }
  }
  if (!parsed.key) {
    return { ok: false, reason: "missing-key" };
  }
  if (!parsed.ctrl && !parsed.alt) {
    return { ok: false, reason: "no-modifier" };
  }
  if (parsed.ctrl && parsed.alt) {
    return { ok: false, reason: "ctrl-alt" };
  }
  const normalizedText = normalize(parsed);
  if (BROWSER_RESERVED.has(normalizedText.toUpperCase())) {
    return { ok: false, reason: "browser-reserved", normalized: normalizedText };
  }
  return { ok: true, normalized: normalizedText };
};

// 把键盘事件转成快捷键字符串；返回空串表示只是修饰键本身
export const shortcutFromEvent = (event: KeyboardEvent) => {
  const key = event.key;
  if (["Control", "Alt", "Shift", "Meta"].includes(key)) {
    return "";
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) {
    parts.push("Ctrl");
  }
  if (event.altKey) {
    parts.push("Alt");
  }
  if (event.shiftKey) {
    parts.push("Shift");
  }
  const normalizedKey = normalizeKeyName(key);
  if (!normalizedKey) {
    return "";
  }
  parts.push(normalizedKey);
  return parts.join("+");
};

export type ActionShortcutStatus = {
  shortcut: string;
  // manifest 里有建议快捷键但读出来是空串 -> 被其他扩展占用，浏览器静默丢弃了
  conflict: boolean;
};

// 读取“打开书签管理”（_execute_action）当前生效的快捷键及冲突状态
export const getActionShortcutStatus = async (): Promise<ActionShortcutStatus> => {
  try {
    const commands = await chrome.commands.getAll();
    const action = commands.find(command => command.name === "_execute_action");
    const shortcut = action?.shortcut ?? "";
    const manifestCommands = chrome.runtime.getManifest().commands as Record<string, any> | undefined;
    const suggested = manifestCommands?.["_execute_action"]?.suggested_key;
    const suggestedText = typeof suggested === "string" ? suggested : (suggested?.default ?? "");
    return {
      shortcut,
      conflict: !shortcut && !!suggestedText
    };
  } catch {
    return { shortcut: "", conflict: false };
  }
};

// 是否支持编程方式直接修改快捷键（目前仅 Firefox 的 browser.commands.update）
export const canUpdateShortcut = () => {
  return typeof (chrome.commands as any)?.update === "function";
};

export const updateActionShortcut = async (shortcut: string) => {
  await (chrome.commands as any).update({ name: "_execute_action", shortcut });
};
