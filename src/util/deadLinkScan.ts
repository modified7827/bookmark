import { reactive, ref } from "vue";
import { DEAD_LINK_RESULTS_KEY } from "@/util/constants";
import { storageGet, storageSet } from "@/util/storage";

// ==================== 类型与存储 ====================
// 死链检测三分类（刻意不做二元判断，避免 CF 拦截/登录墙误伤）：
// dead=确认失效(404/410等) suspect=疑似失效(超时/5xx/连接失败) protected=无法判断(有防护或需登录) ok=正常
export type DeadLinkStatus = "dead" | "suspect" | "protected" | "ok";

export interface DeadLinkEntry {
  status: DeadLinkStatus;
  httpStatus?: number;   // 404/403 等原始状态码，用于徽标与筛选
  checkedAt: number;
  error?: string;        // timeout / unreachable / redirect-loop
  dismissed?: boolean;   // 用户右键移除标记（判错纠正）
  url: string;
  title: string;
}

export type DeadLinkResults = Record<string, DeadLinkEntry>;

export const deadLinkVersion = ref(0);

export const getDeadLinkResults = (): DeadLinkResults => storageGet<DeadLinkResults>(DEAD_LINK_RESULTS_KEY) ?? {};

const saveDeadLinkResults = (results: DeadLinkResults) => {
  storageSet(DEAD_LINK_RESULTS_KEY, results);
  deadLinkVersion.value++;
};

// 单个书签的当前有效标记（未忽略且非 ok）；右键菜单构建时用，非响应式读取
export const getActiveDeadMark = (id: string): DeadLinkEntry | undefined => {
  const entry = getDeadLinkResults()[id];
  if (!entry || entry.dismissed || entry.status === "ok") return undefined;
  return entry;
};

export const dismissDeadMark = (id: string) => {
  const results = getDeadLinkResults();
  if (results[id]) {
    results[id].dismissed = true;
    saveDeadLinkResults(results);
  }
};

export const restoreDeadMark = (id: string) => {
  const results = getDeadLinkResults();
  if (results[id]?.dismissed) {
    delete results[id].dismissed;
    saveDeadLinkResults(results);
  }
};

// 检测记录整体移除（书签被删除后清理）
export const removeDeadEntries = (ids: string[]) => {
  const results = getDeadLinkResults();
  let changed = false;
  for (const id of ids) {
    if (results[id]) {
      delete results[id];
      changed = true;
    }
  }
  if (changed) saveDeadLinkResults(results);
};

// ==================== 单链接检测 ====================
const CHECK_TIMEOUT = 12000;

const classifyResponse = (res: Response): Pick<DeadLinkEntry, "status" | "httpStatus"> => {
  const code = res.status;
  const hasCf = !!(res.headers.get("cf-ray") || res.headers.get("cf-mitigated") || (res.headers.get("server") ?? "").includes("cloudflare"));
  if (code === 404 || code === 410) return { status: "dead", httpStatus: code };
  if (code >= 500) return { status: "suspect", httpStatus: code };
  // 401/403/429 或 CF 特征的错误响应：有防护/需登录/被限流，不等于死链
  if (code === 401 || code === 403 || code === 429) return { status: "protected", httpStatus: code };
  if (hasCf && code >= 400) return { status: "protected", httpStatus: code };
  if (code >= 400) return { status: "suspect", httpStatus: code };
  return { status: "ok", httpStatus: code };
};

const checkOneUrlOnce = async (url: string): Promise<Pick<DeadLinkEntry, "status" | "httpStatus" | "error">> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      credentials: "include",
      cache: "no-store",
      headers: { "Accept": "text/html,application/xhtml+xml" }
    });
    // 只关心状态与响应头，立即取消 body 下载避免浪费带宽
    res.body?.cancel().catch(() => {});
    return classifyResponse(res);
  } catch (e: any) {
    if (e?.name === "AbortError") return { status: "suspect", error: "timeout" };
    const msg = String(e?.message ?? "");
    if (msg.includes("redirect")) return { status: "suspect", error: "redirect-loop" };
    // fetch 无法细分 DNS 失败/连接拒绝/断网，统一 unreachable 归为疑似（批量失效由熔断兜底）
    return { status: "suspect", error: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
};

// ==================== 扫描引擎 ====================
// 并发池 6 + 单主机串行（礼貌且避免触发 WAF 限流）+ 熔断（大面积失败多半是用户自己断网）
const CONCURRENCY = 6;
const STALE_MS = 7 * 24 * 60 * 60 * 1000; // 7 天内查过的跳过（增量检测）
const CIRCUIT_SAMPLE = 30;   // 前 30 个结果统计失败率
const CIRCUIT_RATIO = 0.6;   // 网络错误占比超 60% 熔断

export interface ScanTarget {
  id: string;
  url: string;
  title: string;
}

export const scanState = reactive({
  running: false,
  paused: false,
  total: 0,
  done: 0,
  dead: 0,
  suspect: 0,
  protected: 0,
  ok: 0,
  skipped: 0,
  abortReason: "" as "" | "network" | "user",
  finished: false
});

let cancelFlag = false;

export const cancelScan = () => {
  cancelFlag = true;
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export const startScan = async (targets: ScanTarget[], forceRescan = false) => {
  if (scanState.running) return;
  cancelFlag = false;
  const results = getDeadLinkResults();
  const now = Date.now();
  // 增量：7 天内查过且未忽略的跳过
  const pending = forceRescan ? [...targets] : targets.filter(t => {
    const entry = results[t.id];
    return !entry || now - entry.checkedAt > STALE_MS;
  });
  const skipped = targets.length - pending.length;
  Object.assign(scanState, {
    running: true, paused: false, total: pending.length, done: 0,
    dead: 0, suspect: 0, protected: 0, ok: 0, skipped,
    abortReason: "", finished: false
  });
  if (!pending.length) {
    scanState.running = false;
    scanState.finished = true;
    return;
  }

  const queue = [...pending];
  const inFlightHosts = new Set<string>();
  let networkErrors = 0;
  let sampled = 0;
  let dirty = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (dirty) {
      saveDeadLinkResults(results);
      dirty = false;
    }
  };
  const scheduleFlush = () => {
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flush();
      }, 1500);
    }
  };

  const worker = async () => {
    while (queue.length && !cancelFlag) {
      // 取第一个主机未被占用的任务，实现单主机串行
      let idx = -1;
      for (let i = 0; i < queue.length; i++) {
        if (!inFlightHosts.has(hostOf(queue[i].url))) {
          idx = i;
          break;
        }
      }
      if (idx === -1) {
        await new Promise(r => setTimeout(r, 120));
        continue;
      }
      const task = queue.splice(idx, 1)[0];
      const host = hostOf(task.url);
      inFlightHosts.add(host);
      try {
        const r = await checkOneUrl(task.url);
        const prev = results[task.id];
        results[task.id] = {
          status: r.status,
          httpStatus: r.httpStatus,
          checkedAt: Date.now(),
          error: r.error,
          // 复检时保留用户已做的忽略决策；状态变了则重置让用户重新看到
          dismissed: prev?.dismissed && prev.status === r.status ? true : undefined,
          url: task.url,
          title: task.title
        };
        scanState[r.status]++;
        scanState.done++;
        dirty = true;
        scheduleFlush();
        // 熔断统计：只统计网络层错误（unreachable/timeout），HTTP 错误码不算
        if (sampled < CIRCUIT_SAMPLE) {
          sampled++;
          if (r.error) networkErrors++;
          if (sampled === CIRCUIT_SAMPLE && networkErrors / CIRCUIT_SAMPLE >= CIRCUIT_RATIO) {
            cancelFlag = true;
            scanState.abortReason = "network";
          }
        }
      } finally {
        inFlightHosts.delete(host);
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  if (flushTimer) clearTimeout(flushTimer);
  flush();
  scanState.running = false;
  scanState.finished = true;
  if (cancelFlag && scanState.abortReason !== "network") scanState.abortReason = "user";
};

// 网络类错误（unreachable/timeout）重试一次再定案：一次性抖动不应误标；
// 已得 HTTP 状态码的结果（含 404/5xx）不重试——服务器明确答复了
export const checkOneUrl = async (url: string): Promise<Pick<DeadLinkEntry, "status" | "httpStatus" | "error">> => {
  const first = await checkOneUrlOnce(url);
  if (!first.error) return first;
  await new Promise(r => setTimeout(r, 1500));
  return checkOneUrlOnce(url);
};

// ==================== 权限 ====================
const HOST_PERMISSIONS = { origins: ["http://*/*", "https://*/*"] };

export const ensureHostPermission = async (): Promise<boolean> => {
  const has = await chrome.permissions.contains(HOST_PERMISSIONS);
  if (has) return true;
  // 必须在用户手势中调用；只弹一次，授权后永久有效
  return chrome.permissions.request(HOST_PERMISSIONS);
};
