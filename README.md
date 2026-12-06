# OpenCodeExplorerExtension

**English** · [Català](README.ca.md)  
📥 [**Install guide**](install.md) — get it running in OpenCode Desktop in minutes, no marketplace needed

OpenCodeExplorerExtension is a plugin for **OpenCode Desktop** (v2.4.x) that enriches the app with a general-purpose file explorer, a git changes panel, high-level file viewers (image, code, Markdown, binary, CSV/TSV, media, PDF/HTML) and tools for the AI agent — all inside the app's side panel.

Everything runs locally: files are read through the OpenCode server API. The plugin uses no external services and needs no API keys, accounts or subscriptions.

## Install

Want to try it? The plugin is distributed from this repository: clone it, install the dependencies and register it in OpenCode's config file. Step-by-step instructions (clone, install, configure, verify, update, uninstall and troubleshooting) are in **[install.md](install.md)** — available in [English](install.md) and [Català](install.ca.md).

In short:

```sh
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
cd OpenCodeExplorerExtension
npm install
```

Then add the plugin to `~/.config/opencode/opencode.json` (see the guide).

## Support the project

OpenCodeExplorerExtension is free and open source. If you enjoy it and want to support its development, you can invite the author a coffee:

[![PayPal](https://img.shields.io/badge/PayPal-Donate-00457C?logo=paypal&logoColor=white)](https://paypal.me/elricdog) [![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-Donate-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/elricdog)

## 1. Feature overview

| Area | What it does |
| --- | --- |
| Explorer — Project | Tree of the project directory with per-directory lazy loading, git change markers and debounced file search |
| Explorer — Computer | General-purpose explorer of the whole system: drive list on Windows (PowerShell `DriveInfo`, with a stat-based fallback), `/` root elsewhere, «up» navigation, «..» (parent) and root shortcut entries at the top of every listing, editable path bar, hidden-files toggle and refresh; up to 2000 entries per directory with a truncation warning. Listings switch between a classic list and a **gallery view** with mini thumbnails for images (and SVG) and large type icons with an extension badge for everything else. In list view, a **details toggle** adds a second line per entry with size, modified/created dates and the read-only attribute (full details in the tooltip). The «Home» button opens the configured home folder (Settings › Personal Tools) or, by default, the current session's project folder. Favorite folders live in a dropdown (pin button) next to «Home», with a full management dialog: add by path or the current folder, rename, reorder and remove. The listing supports keyboard navigation (↑↓ / Home / End, Enter opens, type-ahead by name); gallery thumbnails are cached (LRU, keyed by path + size + mtime), so re-visiting a folder is instant |
| Explorer integration | A single click on a file opens it in the Viewer; the context menu offers: open in viewer, open in the native viewer, attach to prompt, open with the default app, open in the editor, **pin/unpin the file**, copy path and reveal in the file manager. Folders can be marked/unmarked as favorites from the context menu, and the explorer remembers the current folder even when a file opens in the viewer |
| Quick open & recents | A **Quick Open** side tab (`Ctrl+Shift+O`): fuzzy search over the workspace files (the app's own search, keyboard navigation ↑↓/Enter/Esc). With an empty query it lists the **pinned files** and the **recently opened files** (last 20, recorded whenever the viewer loads a file); every row can be pinned/unpinned in place |
| Content search | A **Search** side tab (`Ctrl+Shift+F`): plain or regex search over the project's text files (binaries skipped), with case-sensitivity toggle, results grouped per file with highlighted line previews — clicking a result opens the file in the Viewer at that line |
| Git diff & history | When a file has uncommitted changes, the Viewer offers a **diff** against `HEAD` in unified or split view (untracked files render as pure additions); a **history** dropdown lists the file's commits (`git log --follow`) and diffs the working tree against any of them; **find references** prefills the content search with the file's stem |
| Viewer navigation | **Breadcrumbs** under the toolbar: every path segment opens its folder in the Explorer (computer mode). **Previous / next file** buttons and a dropdown listing all open viewer tabs. Files can be pinned from the toolbar; the agent's `open_file` tool accepts an optional `line` to focus a line. **Compare with…** diffs the file against any second file (`git diff --no-index`, no repository needed); **split view** renders two viewers side by side (the side panel widens and restores on exit) |
| Git panel | List of the session's changed files with states (added / modified / deleted), +/− counts and a button to open the native review |
| Image viewer | Canvas-based: zoom to cursor, pan, fit / width / height / 100%, rotate and flip, pixel inspector (RGB / HEX / α under the cursor, click to copy), brightness / contrast / saturation filters, grayscale and invert, rule-of-thirds grid, checker / dark / light backgrounds and a smoothing toggle; **metadata panel** (JPEG EXIF — camera, exposure, ISO, GPS… — and PNG text chunks / image info); info bar with dimensions, size, MIME, zoom and rotation |
| Code & text viewer | Custom syntax highlighter for ~20 languages, line numbers, active line, in-file search (Ctrl+F: previous / next, match count, case sensitivity, regex), **go to line (Ctrl+G)**, **code outline dropdown** (functions / classes / types with click-to-jump), **clickable relative imports** (resolve and open the imported file), word wrap, font size, copy all and an info bar (language, lines, characters, encoding, truncation) |
| Markdown viewer | Rendered with `marked` + `DOMPurify`: GFM tables, task lists, strikethrough; rendered / source toggle, table of contents, relative images loaded from disk, highlighted code blocks and smart link handling (anchors, external links, relative files) |
| Binary viewer | Hex dump with offsets and an ASCII pane, strings view (printable sequences), **structure view** (PNG chunks with text payloads, ELF headers / program headers / sections with names), byte search, type detection by magic signature (PNG, JPEG, ZIP, ELF, PE, PDF, SQLite, MP4, …), Shannon entropy as an encryption / packing hint and chunked loading up to 4 MiB |
| JSON viewer | Collapsible tree with expand / collapse-all and copy, **in-tree search** (matches highlighted, ancestors auto-expanded, match count) and **copy node path** (JSONPath-style `$.a.b[0]`) per row; invalid JSON falls back to the raw highlighted text |
| Office viewer | Best-effort preview of docx / pptx / xlsx (unzipped in the browser): document paragraphs, slide texts and spreadsheet grids with a sheet selector — no formatting |
| Font viewer | Renders the sample text in the font itself (FontFace API), with adjustable size and a custom sample |
| Archive viewer | Lists ZIP-family archives (zip, jar, war, apk) straight from the central directory: name, sizes, method and date; ZIP64 supported |
| Table viewer | CSV / TSV with a sticky header, automatic or manual delimiter, quote-aware parsing, cell-click copy, **column sorting** (numeric-aware, asc → desc → off) and **numeric statistics** for the sorted column (min / max / mean / count) |
| Media viewer | Native audio and video players with info (duration, dimensions); embedded PDF / HTML frame (HTML rendered without scripts) |
| Commands & shortcuts | Command palette: *toggle Explorer panel* (`Ctrl+Shift+E`), *toggle Git panel* (`Ctrl+Shift+G`), *quick open file…* (`Ctrl+Shift+O`), *search in files…* (`Ctrl+Shift+F`), *open a file in the viewer…* (system file picker, multi-select) and *reveal project in file manager*; the panel «+» menu repeats them; shortcuts are reassignable in Settings › Shortcuts |
| Settings | Own page (*Personal Tools*): show change counts, external editor app, home folder, viewer font size and word wrap |
| Agent tools | `project_tree`: compact project tree (folders first, common noise omitted, configurable depth). `open_file`: opens a project file in the Viewer panel through an RPC event; accepts an optional `line` (1-based) to focus a line |

The plugin registers under the ID `personal-tools` (visible in Settings › Extensions › Plugins) and its UI is available in English and Catalan.

## 2. Technology stack

| Concern | Choice |
| --- | --- |
| Language | TypeScript 5.6 |
| GUI | Solid JS, through the experimental `@opencode/plugin/gui` API (pinned to 2.4.5, the tested app version) |
| Server | `@opencode/plugin` server API: agent tools + RPC methods |
| Build | Vite 8 with the `gui()` preset of `@opencode/plugin/gui/vite` |
| Markdown | `marked` 18 + `DOMPurify` 3 (bundled inline into the GUI bundle) |
| Syntax highlighting | Custom sticky-rule tokenizer (~20 languages, zero heavy dependencies) |
| File access | Server RPC (`fsList`, `fsStat`, `fsReadText`, `fsReadBytes`): the GUI window has no direct filesystem access |

### Project structure

```
OpenCodeExplorerExtension/
├── package.json              # exports: "." (server), "./rpc" (contract), "./gui-experimental" (GUI bundle)
├── vite.config.ts            # gui() preset
├── tsconfig.json
├── dist/
│   └── gui-experimental.cjs  # prebuilt GUI bundle (committed; regenerate with npm run build)
├── src/
│   ├── index.ts              # server: agent tools + RPC methods
│   ├── rpc.ts                # shared RPC contract (schemas)
│   ├── gui.tsx               # GUI bundle entry
│   └── gui/
│       ├── definition.ts     # i18n (en / ca) + preferences store
│       ├── window.tsx        # setup: panels, commands, menus, settings, RPC event
│       ├── opener.ts         # path and viewer-tab helpers
│       ├── explorer.tsx      # Explorer view (project / computer, search, context menu)
│       ├── tree.tsx          # recursive tree component
│       ├── git.tsx           # Git view
│       ├── settings.tsx      # settings page
│       ├── viewer/           # the viewers: index, kind, load, highlight,
│       │                     # image, code, markdown, binary, table, media,
│       │                     # json, font, office, zip
│       └── styles.css        # styles, injected through the Style registry
└── test/
    └── smoke.cjs             # mock-based smoke test of the built bundle
```

## 3. Building from source

Requirements: Node.js ≥ 20 (tested with Node 24) and npm.

```sh
npm install
npm run build        # compiles dist/gui-experimental.cjs
npm run watch        # build in watch mode (hot-reloads the plugin in open windows)
npm run typecheck    # tsc --noEmit
node test/smoke.cjs  # smoke test of the built bundle
```

The repository ships the **prebuilt GUI bundle**, so after `npm install` the plugin works without building. Rebuild (`npm run build`) after changing anything under `src/`.

## 4. RPC contract

| Method / event | Purpose | Limits |
| --- | --- | --- |
| `openFile` (event) | The GUI opens a project file in the Viewer panel; optional `line` focuses a line | — |
| `fsList` | Drive list or entries of an absolute directory | 2000 entries per directory |
| `fsStat` | Size, modification time and type of a path | — |
| `fsReadText` | Text with encoding detection (BOM, strict UTF-8, windows-1252 fallback, NUL → binary) | 2 MiB default, 16 MiB cap |
| `fsReadBytes` | base64 byte chunk with offset and limit (images, binaries, media) | 256 KiB default, 16 MiB cap |
| `fsDetails` | Size, dates and attributes of many paths (explorer details rows) | 2000 paths per call |
| `searchInFiles` | Text search over a directory (plain or regex, case sensitivity); binaries and huge files skipped | 500 results, 5000 files, 2 MiB per file |
| `gitDiff` | Unified diff of a file against `HEAD` (default) or a commit; untracked files as pure additions; `otherPath` compares two arbitrary files (`--no-index`) | 2 MiB / 4000 lines |
| `gitFileHistory` | Commit history of a file (`git log --follow`) | 100 commits per call |

## 5. Third-party dependencies and licences

All dependencies are free and open source.

| Dependency | Version | Licence |
| --- | --- | --- |
| `@opencode/plugin` | 2.4.5 (pinned) | MIT |
| `marked` | 18.4 | MIT |
| `DOMPurify` | 3.5 | MPL-2.0 OR Apache-2.0 |
| `fflate` | 0.8 | MIT |
| `solid-js` (provided by the host at runtime) | 1.9 | MIT |
| `vite` + `vite-plugin-solid` (dev) | 8.4 / 2.11 | MIT |
| `typescript` (dev) | 5.6 | Apache-2.0 |

## 6. Tests

`test/smoke.cjs` loads the built bundle against a mocked GUI host and verifies the registration surface: exports (plugin, i18n en / ca), preferences store, style registration, the two side panels and their tab lists, the six commands, the five menu items, the settings page, the RPC subscription, the `openFile` → viewer routing and the command behaviours.

`test/parse-fase3.ts` covers the pure parsing modules (code outline, PNG/JPEG metadata, PNG/ELF structure) against handcrafted fixtures; it runs directly on Node with type stripping (Node ≥ 23.6).

```sh
node test/smoke.cjs
node test/parse-fase3.ts
```

## 7. Notes and limitations

- The GUI API (`@opencode/plugin/gui`) is **experimental** and may change between app versions; the dependency is pinned to 2.4.5. If a future app version breaks the plugin, the fix is usually a version bump.
- Viewers truncate very large files (text 4 MiB, bytes 16 MiB, hex 4 MiB, code 3000 lines, CSV 1000 rows); use «Open with the default app» for larger files.
- In-file search is line-based (regexes do not span lines).
- The Windows drive list shells out to PowerShell once per 30 s (cached); if PowerShell is unavailable it falls back to parallel stat probes.

## License

MIT — see [LICENSE](LICENSE).
