# Bookmark Organizer

[中文](./README.md) | **English**

## Links

Edge Extension: [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/ldlncfjmkghdkcnlgpmhhngaodkadjfo)

## Overview

A bookmark-bar style extension that lets Microsoft Edge surface far more bookmarks than the native bar.

This project is a fork of [X-X-X-X-X-X-X-X-X-X-X-X-X/Bookmark](https://github.com/X-X-X-X-X-X-X-X-X-X-X-X-X/Bookmark), developed **with the original author's permission**. Our sincere thanks for the generous open-source work.

## What's enhanced in this fork

A systematic rebuild around *organizing* and *instant reach*:

- **Waterfall organizing dashboard**: the popup opens directly into a waterfall home where folders are laid out as cards — no more clicking through nested directories
  - Cards are balanced across columns by height; headers stick while scrolling and click-to-return
  - Bookmark rows drag to reorder and move across folders, written straight back to browser bookmarks
  - Folder cards themselves are draggable, with edge auto-scroll
- **True pinning**: pin unlimited folder cards; newly pinned cards go first, can still be manually ordered, and are exempt from smart sorting
- **Smart sorting** (two independent toggles in settings, both on by default)
  - By frequency: more-visited bookmarks and cards rank higher
  - By recency: weighted with a 7-day half-life decay
  - One scoring system governs cards, bookmarks and search results
  - Frozen within a session: cards never jump while you work; ordering refreshes on your next visit
- **Fast search loop**: the search box is auto-focused on open; fuzzy matching across titles, folder paths, groups, URLs and domains (multi-keyword AND); `↑/↓` to navigate, `Enter` to open, `Esc` to go back
- **Multi-select batch operations**: right-click to multi-select — checkmark circles appear at row tails, and each card header offers select-all/deselect-all
- **Dead link detection**: scan every bookmark on a full-page dashboard with a three-way classification to avoid false positives — only 404/410 counts as confirmed dead and can be batch-cleaned; sites behind Cloudflare, login walls, or merely slow are marked "inconclusive" and never mislabeled; results are cached incrementally so re-scans only check stale entries; filter by status code with inline search
- **Duplicate bookmark detection**: runs only when you press "Start scan", pure local analysis; exact and suspect duplicates are shown separately with full URLs, pick the keeper per group, batch-clean into the recycle bin with restore support
- **Global recycle bin**: every deletion (context menu, dead link cleanup) goes to the bin first — completely invisible in the browser's bookmark manager; restore to the original path with one click, purge manually when sure; entries carry source badges with reasons (404 etc.), source filters, batch restore/purge, manual clearing of entries older than N days, and a live item count on the nav button
- **Two window sizes**: standard 520px / large 800px, or organize everything in a full-page tab
- Visual refresh: every page (including drill-down lists and search results) shares one page frame and one control spec (buttons/switches/sliders/tags/chips), with unified "Home + current location" breadcrumb navigation, consistent in light & dark themes; the third-party UI library was removed, roughly halving script size

## Highly recommended: set your own shortcut

The default shortcut `Ctrl+Shift+Y` (`Command+Shift+Y` on Mac) opens the popup with the search box **already focused** — press, type, Enter. This is the most efficient way to use the extension.

Head to `edge://extensions/shortcuts` and bind it to whatever feels natural. Once it becomes muscle memory, reaching any bookmark takes two seconds without touching the mouse: shortcut → type → Enter.

## Changelog

Release notes for every version are archived by version number in [public/changelogs](https://github.com/modified7827/bookmark/tree/main/public/changelogs) (bilingual, zh/en). The in-extension Settings page shows the current version's notes at the bottom, with a direct link to the full archive.

## Screenshots

**Waterfall organizing home**: Most-used / recently-added Top10 cards pinned first (gold/silver/bronze visit badges), folder cards laid out flat, pinned cards highlighted, bookmarks and cards draggable

<img src="./screenshot/1.png" width="720" />

**Fast search**: Fuzzy match across all fields, wide rows show the path, `↑/↓` to highlight, `Enter` to open

<img src="./screenshot/2.png" width="720" />

**Dead link detection**: Three-way classification to avoid false positives — only 404/410 counts as confirmed dead; filter chips by status, search by status code, batch cleanup

<img src="./screenshot/3.png" width="720" />

**Duplicate detection**: Start the scan yourself; exact and suspect duplicates are separated with full URLs, pick the keeper per group, batch-clean into the recycle bin

<img src="./screenshot/4.png" width="720" />

**Recycle bin**: Source tags tell manual / dead-link / duplicate / AI deletions apart, batch restore and purge, live item count on the nav button

<img src="./screenshot/5.png" width="720" />

**Dark theme**: Home and every management page share one page frame and one control spec, consistent in light and dark

<img src="./screenshot/6.png" width="720" />

## Feedback

If you find it useful, please leave a review on the [Edge Add-ons store](https://microsoftedge.microsoft.com/addons/detail/ldlncfjmkghdkcnlgpmhhngaodkadjfo); if something is missing or not working for you, tell us — let's make this extension better together. Issues and emails are both welcome: `bookmarkdev#outlook.com` (replace `#` with `@`)

## RUN

```shell
npm install
npm run build
```

## Acknowledgments

**This extension would not exist without the original open-source project.**

The original repository: [X-X-X-X-X-X-X-X-X-X-X-X-X/Bookmark](https://github.com/X-X-X-X-X-X-X-X-X-X-X-X-X/Bookmark)

The original author's Edge Add-ons page: [bookmarks书签管理-疯子的天空](https://microsoftedge.microsoft.com/addons/detail/bookmarks%E4%B9%A6%E7%AD%BE%E7%AE%A1%E7%90%86%E7%96%AF%E5%AD%90%E7%9A%84%E5%A4%A9%E7%A9%BA/gedhecaldmggohkefcllkmpnhojmabap)

Everything here stands on the foundation the original author built. The QR code below is **the original author's WeChat donation code** — if you find this useful, please send your support to them; they deserve it.

<img src="./screenshot/pay1.png" width="250" />
