# 隐私政策 / Privacy Policy

生效日期：2026-12-04
Effective date: 2026-12-04

---

## 中文版

### 我们的核心承诺

**书签整理大师不收集、不传输、不分享、不出售任何用户数据。** 扩展没有自己的服务器，没有账号体系，没有统计埋点，没有任何形式的网络上传。你的一切数据都只保存在你自己的浏览器里。

### 扩展访问的数据及用途

| 数据 | 用途 | 存储位置 |
|------|------|----------|
| 浏览器书签（标题、网址、目录结构） | 展示书签列表、瀑布流整理、搜索匹配；拖拽整理时按你的操作移动书签 | 不复制存储，直接读取浏览器书签系统 |
| 书签使用统计（点击次数、最近访问时间） | 智能排序、"常用书签"功能 | 仅浏览器本地存储 |
| 界面偏好设置（主题、窗口尺寸、排序开关等） | 记住你的个性化设置 | 仅浏览器本地存储 |
| 网站图标（favicon） | 在书签旁显示网站图标，通过浏览器内置 `_favicon` API 本地解析 | 不经过任何第三方服务 |

### 我们不会做的事

- 默认情况下，不会把任何数据发送到扩展之外的任何服务器（唯一的例外是下方"可选网络功能"，且均需你主动配置或触发）
- 不会与任何第三方共享数据用于其自身目的
- 不会将数据用于广告、画像或任何与书签管理无关的用途
- 不使用远程代码，扩展全部代码均包含在安装包内
- 不追踪你的浏览行为；使用统计仅在你主动点击扩展内的书签时，在本地累加次数

### 可选网络功能（需你主动配置或触发，默认关闭）

#### AI 接口服务（本地桥接，需你主动开启）

- 该功能**只有在你于设置中主动开启"AI 接口服务"后**才会工作，未开启时不会产生任何网络请求
- 开启后，扩展仅与 **127.0.0.1 回环地址**上由你自行启动的本地桥接进程通信（配对令牌由扩展生成，桥接需持同一令牌才能接入）
- 本地 AI 助手可经桥接查看、搜索、新建、编辑、移动、删除你的书签；删除一律进入扩展内回收站（标记"AI 操作"来源），可一键恢复
- 桥接进程与 AI 助手之间的通信也发生在本机回环地址；**书签数据不离开你的设备**，不经过扩展开发者的任何服务器
- 你可以随时关闭开关，关闭后扩展立即停止与桥接的一切通信

#### 死链接检测（需你主动触发）

- **只有在你主动触发检测时**，扩展才会向书签中的网址逐个发起请求，以判断网页是否仍可访问
- 这些请求**直接发往书签目标网站本身**——相当于你自己点开了一次这个网址，目标网站的服务器日志可能因此留下一条访问记录
- 除目标网站本身外，检测过程不向任何其他服务器发送数据；检测结果仅保存在你的本地浏览器中

### 数据的删除

- 使用统计可通过设置页"清空常用书签"一键清除
- 卸载扩展后，浏览器会移除扩展的本地存储数据
- 你的书签本身属于浏览器书签系统，不受扩展卸载影响

### 开源与联系

本扩展为开源软件，全部代码可审计：<https://github.com/modified7827/bookmark>
如有隐私相关问题，欢迎在该仓库提交 Issue。

---

## English Version

### Our core commitment

**Bookmark Organizer does not collect, transmit, share, or sell any user data.** The extension has no server, no account system, no analytics, and no network upload of any kind. All your data stays inside your own browser.

### Data the extension accesses and why

| Data | Purpose | Where it is stored |
|------|---------|--------------------|
| Browser bookmarks (titles, URLs, folder structure) | Displaying bookmark lists, the waterfall organizer view, and search matching; moving bookmarks only when you drag them | Not copied anywhere; read directly from the browser's bookmark system |
| Bookmark usage stats (click counts, last-used time) | Smart sorting and the "Frequently used" feature | Browser local storage only |
| UI preferences (theme, window size, sorting options) | Remembering your personal settings | Browser local storage only |
| Website icons (favicons) | Displaying site icons next to bookmarks, resolved locally through the browser's built-in `_favicon` API | Never passes through any third-party service |

### What we never do

- By default, never send any data to any server outside the extension (the only exceptions are the optional network features below, each of which requires your explicit configuration or action)
- Never share data with any third party for their own purposes
- Never use data for advertising, profiling, or anything unrelated to bookmark management
- No remote code: all JavaScript is bundled inside the extension package
- No browsing-behavior tracking: usage stats are simply local counters incremented when you click a bookmark inside the extension

### Optional network features (require your explicit setup or action; off by default)

#### AI interface service (local bridge, requires your explicit opt-in)

- This feature **only works after you enable "AI interface service" in Settings**; no network requests are made while it is off
- When enabled, the extension communicates only with a local bridge process on the **127.0.0.1 loopback address** that you launch yourself (the extension generates a pairing token; the bridge must present the same token to connect)
- A local AI agent can view, search, create, edit, move and delete bookmarks through the bridge; every deletion lands in the extension's recycle bin (badged as "AI") and can be restored with one click
- Communication between the bridge and the AI agent also happens on the loopback address; **bookmark data never leaves your device** and never passes through any server of the extension developer
- You can turn the switch off at any time, after which the extension immediately stops all communication with the bridge

#### Dead link detection (requires your explicit action)

- **Only when you manually trigger a check** does the extension request each bookmarked URL to determine whether the page is still reachable
- These requests go **directly to the bookmarked websites themselves** — equivalent to you opening the link once, so the target site's server logs may record a visit
- No data is sent to any server other than the target sites themselves; detection results are stored only in your local browser

### Deleting your data

- Usage stats can be cleared at any time via "Clear frequently used bookmarks" on the settings page
- Uninstalling the extension removes its local storage through the browser
- Your bookmarks themselves belong to the browser's bookmark system and are unaffected by uninstalling

### Open source and contact

This extension is open source and fully auditable: <https://github.com/modified7827/bookmark>
For privacy questions, please open an issue in that repository.
