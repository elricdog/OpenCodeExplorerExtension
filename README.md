# OpenCode Explorer

**English** · [Català](README.ca.md)
📥 [**Install guide**](install.md) — get it running in OpenCode Desktop in minutes, no marketplace needed

**Quick install** — one command, no build needed:

```
# Windows (PowerShell)
irm https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.ps1 | iex

# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.sh | bash
```

Prefer an AI? [Paste this instruction to it](install.md#one-command-install-recommended).

OpenCode Explorer is a **dual-pane file manager** for OpenCode Desktop (and rebrands like SMIOpenCode), in the spirit of Total Commander and Midnight Commander: two independent panes with cursors and multi-selection, a Total Commander-style keyboard, file operations (copy, move, rename, mkdir, delete), high-level file viewers (code, Markdown, image, CSV, JSON, binary) and tools for the AI agent — all inside the app's side panel.

Everything runs locally: files are read through the OpenCode server API. The plugin uses no external services and needs no API keys, accounts or subscriptions.

## Screenshots

| **Dual-pane manager** — two independent panes with name/size/date columns, path bar, per-pane history and quick filter; git change markers (here `U` on an untracked file). |
| --- |
| ![Dual-pane manager](docs/screenshots/03-manager.png) |
| **Quick view (F3)** — preview strip under the panes showing the text head of the cursor file. |
| --- |
| ![Quick view](docs/screenshots/04-quickview.png) |
| **Content search (Ctrl+Shift+G)** — matches grouped per file with line numbers and highlighted previews; status bar with match and scanned-file counts. |
| --- |
| ![Content search](docs/screenshots/05-search.png) |
| **Quick open (Ctrl+Shift+U)** — fuzzy search over the project files (`mngr` finds `src/gui/manager.tsx`). |
| --- |
| ![Quick open](docs/screenshots/06-quickopen.png) |
| **Code viewer** — the viewer panel opens a file in its own tab: line numbers, syntax highlighting and an info bar (language, lines, encoding, size). The tab strip also keeps the Files tab. |
| --- |
| ![Code viewer](docs/screenshots/02-viewer.png) |

## 1. Feature overview

| Area | What it does |
| --- | --- |
| Dual panes | Two independent listings (left/right) of any folder or drive; the active pane is highlighted; `Tab` switches between them |
| Listing | Total Commander-style columns (name, size, date), directories first, git change markers (M/A/D/U/R), hidden-files toggle in settings |
| Cursor & selection | Arrow/PgUp/PgDn/Home/End cursor; `Space`/`Ins` toggles selection and steps down; `Ctrl+A` selects all; `Ctrl`/`Shift`+click for point/range selection; type-ahead jumps by name |
| Navigation | `Enter` opens (folder descends, file opens in the viewer), `Backspace` goes up, per-pane history (`Alt+←`/`Alt+→`), drive list, home and up buttons, editable path bar |
| Quick filter | Per-pane incremental filter (`Filtre…` box); `Esc` clears it |
| File operations | `F5` copy to the other pane, `F6` move to the other pane (rename when it is the same folder), `F7` new folder, `F8`/`Del` delete — always behind the app's native confirmation dialog, with per-item results |
| Quick view | `F3` toggles a preview strip under the panes: text head or image thumbnail of the cursor entry |
| Pane toolbars | Each pane has a button bar (new folder, copy, move, delete, edit, quick view, refresh, hidden files, help) and a draggable splitter between the panes |
| Context menu | Right click opens a Windows-style menu: open, edit, quick view, copy/cut/paste (internal clipboard), rename, delete, properties, git diff, open with the default app, show in Explorer |
| Editing | `F4` turns the text and hex viewers into editors: `Ctrl+S` saves with an mtime conflict guard and encoding/BOM preservation; an external-editor button launches the configured editor |
| Viewers | One tab per open file: code/text (Shiki highlighting, virtualized lines, find, go-to-line, wrap, font size, copy), Markdown (GFM, sanitized), image (fit/100% zoom), CSV/TSV (table), JSON (pretty-printed), binary (hex dump with ASCII pane and byte editor) |
| Help | `F1`, the `?` toolbar button or the panel menu open a floating help window: TOC, search and keyboard tables in English/Catalan |
| Search | `Ctrl+Shift+G`: content search over the project (plain, regex, case-sensitive) with per-file groups and highlighted previews; click opens the file |
| Quick open | `Ctrl+Shift+U`: fuzzy search over the project's files |
| Git | Change markers in both panes from `git status`; the app's own review stays available for diffs |
| Agent tools | `project_tree` (compact project tree) and `open_file` (opens a file in the viewer panel, optional line) |
| Commands | `Ctrl+Shift+E` toggles the Files panel; `Ctrl+Shift+G` search; `Ctrl+Shift+U` quick open; `F1` help; `F2` rename; `F4` edit; `Ctrl+C`/`X`/`V` internal clipboard (the app owns `Ctrl+Shift+F`/`Ctrl+Shift+O`/`Ctrl+Shift+P`); all also in the panel's **+** menu and reassignable in Settings › Shortcuts |
| Settings | Own page: hidden files, external editor, home folder, viewer font size and word wrap |
| Languages | English, Catalan and Spanish, following the app language; the help and UI strings are keyed by locale so developers can add more languages |

### New in this release (20 improvements)

1. **Drag & drop between panes** — drag entries onto the other pane to copy; `Ctrl`+drop moves.
2. **Batch rename** — multi-rename dialog with prefix/suffix or regex modes, live preview and a numbered counter.
3. **Auto-refresh** — optional: panes reload themselves every 5 seconds.
4. **Search & replace** — replace across a directory with live per-file preview and optional `.bak` backups.
5. **Tree / flat mode** — per-pane toggle; tree listings are indented breadth-first walks.
6. **Hotlist** — ★ panel with favorite folders, pinned files and recent files.
7. **Archives** — list zip/tar members and extract them into a folder (system `tar`).
8. **Synced panes** — optional: the other pane follows the active pane's navigation.
9. **Git stage / unstage** — from the context menu, on files with change markers.
10. **Editor find & replace** — the F4 editor has a replace bar that rewrites the draft.
11. **Hex streaming** — the binary viewer loads further chunks as you scroll past 64 KiB.
12. **Image navigation** — previous/next between the images of the same folder.
13. **Media viewers** — PDF (embedded), audio and video players.
14. **Preferences export/import** — copy/paste the whole preference store as JSON.
15. **Undo** — copy and move operations are reversible with one click.
16. **Recycle bin browser** — list the Windows recycle bin and restore items.
17. **Open with…** — pick the app (notepad, code, explorer, configured editor).
18. **Directory size** — recursive size on demand from the context menu.
19. **Duplicate finder** — groups files by size and sha256 hash.
20. **Accessibility** — ARIA roles and labels on rows/lists, aria-selected state.

### Refinements (later batches)

- Virtualized pane listing and hex dump: large directories and binaries stay smooth.
- Collapsible tree mode (＋/－ buttons, `Num+`/`Num-`), drop-on-folder drag & drop, overwrite confirmation on collisions.
- Batch-rename collision detection; editor `Ctrl+F`; JSON find bar; image zoom buttons and EXIF (orientation/date); hex copy.
- Quick-open pin (★) and `Ctrl+P`; hotlist remove buttons; `Alt+S` folder size; «Copy to… / Move to…» with a destination prompt.
- Truncated-listing notice, quoted-path tolerance in the path bar, visible focus rings, settings toggles for auto-refresh and sync.
- Glob filter in content search; hex head in the quick view for binaries; keep-extension in batch rename; delete/move actions per duplicate group; table of contents in the Markdown viewer.
- A visual harness (`harness/`) runs the real GUI in a browser with a mock context for pixel-level review.

## 2. Technology stack

| Concern | Choice |
| --- | --- |
| Language | TypeScript 5.6 |
| GUI | Solid JS, through the experimental `@opencode/plugin/gui` API (pinned to 2.5.1) |
| Server | `@opencode/plugin` server API: agent tools + RPC methods |
| Build | Vite 7 with the `gui()` preset of `@opencode/plugin/gui/vite` |
| Markdown | `marked` + `DOMPurify` |
| Syntax highlighting | Custom sticky-rule tokenizer (~zero heavy dependencies) |
| File access | Server RPC (`fsList`, `fsStat`, `fsReadText`, `fsReadBytes`, `fsDetails`, `fsCopy`, `fsMove`, `fsDelete`, `fsMkdir`, `fsRename`, `searchInFiles`, `projectFiles`, `gitStatus`): the GUI window has no direct filesystem access |

### Project structure

```
OpenCodeExplorerExtension/
├── package.json              # exports: "." (server), "./rpc" (contract), "./gui-experimental" (GUI bundle)
├── vite.config.ts            # gui() preset
├── tsconfig.json
├── vitest.config.ts
├── dist/
│   └── gui-experimental.cjs  # prebuilt GUI bundle (committed; regenerate with npm run build)
├── src/
│   ├── index.ts              # server: agent tools + RPC methods
│   ├── rpc.ts                # shared RPC contract (schemas)
│   ├── gui.tsx               # GUI bundle entry
│   └── gui/
│       ├── definition.ts     # i18n (en / ca) + preferences store
│       ├── window.tsx        # setup: panels, commands, menus, settings, RPC event
│       ├── paths.ts          # path and viewer-tab helpers
│       ├── manager.tsx       # dual-pane container + keyboard
│       ├── pane.tsx          # one pane (bar, listing, filter)
│       ├── paneState.ts      # per-pane reactive state (listing, cursor, selection, history, git)
│       ├── quickview.tsx     # F3 preview strip
│       ├── ops.ts            # F5–F8 operations with native dialogs
│       ├── search.tsx        # content search tab
│       ├── quickopen.tsx     # quick open tab
│       ├── viewer/           # viewers: index, kind, highlight, text, markdown, image, table, json, hex
│       └── styles.css        # styles, injected through the Style registry
├── test/
│   ├── paneState.test.ts     # pane logic (listing, selection, history, filter)
│   └── pure.test.ts          # CSV parsing, highlighting, kind detection
└── docs/screenshots/
```

## 3. Building from source

Requirements: Node.js ≥ 20 and npm.

```
npm install
npm run build        # compiles dist/gui-experimental.cjs
npm run watch        # build in watch mode (hot-reloads the plugin in open windows)
npm run typecheck    # tsc --noEmit
npm test             # vitest unit tests
```

The repository ships the **prebuilt GUI bundle**, so after `npm install` the plugin works without building. Rebuild (`npm run build`) after changing anything under `src/`.

## 4. RPC contract

| Method | Purpose | Limits |
| --- | --- | --- |
| `fsList` | Drive list or entries of an absolute directory | 2000 entries per directory |
| `fsStat` | Size, modification time and type of a path | — |
| `fsReadText` | Text with encoding detection (BOM, strict UTF-8, windows-1252 fallback, NUL → binary) | 2 MiB default, 16 MiB cap |
| `fsReadBytes` | base64 byte chunk with offset and limit (images, binaries, media) | 256 KiB default, 16 MiB cap |
| `fsDetails` | Size, dates and attributes of many paths | 2000 paths per call |
| `fsMkdir` / `fsRename` | Create a folder / rename in place | — |
| `fsDelete` | Delete files and directories (recursive) | per-item results |
| `fsCopy` / `fsMove` | Batch copy or move into a destination folder | per-item results, collisions reported |
| `searchInFiles` | Text search over a directory (plain or regex) | 500 results, 5000 files, 2 MiB per file |
| `projectFiles` | Flat file list for quick open | 10 000 files |
| `gitStatus` | Working-tree changes with absolute paths | 2000 changes |
| `gitDiff` | Unified diff of one file against HEAD | 8 MiB |
| `fsWriteText` | Save text with encoding (utf-8 family) and mtime conflict guard | — |
| `fsWriteBytes` | Write a byte chunk at an offset (hex editor) | — |
| `shellOpen` / `showInExplorer` | Open with the default app / reveal in Explorer | — |
| `recycle` | Send paths to the recycle bin (optional setting) | — |
| `recycleList` / `recycleRestore` | Browse the recycle bin / restore an item | Windows COM, XDG elsewhere |
| `openInEditor` | Launch the configured external editor | — |
| `replaceInFiles` | Search & replace with preview or apply (+`.bak`) | 2000 files, 2 MiB per file |
| `dirSize` | Recursive directory size | 20 000 files |
| `findDuplicates` | Duplicate groups by size+sha256 | 5000 files, 16 MiB per file |
| `archiveList` / `archiveExtract` | List / extract zip-tar via system tar | — |
| `gitStage` | Stage or unstage paths | — |
| `fsTree` | Indented tree listing | 2000 entries, depth ≤ 4 |
| `openFile` (event) | The agent asks the GUI to open a project file in the viewer panel | — |

## 5. Third-party dependencies and licences

All dependencies are free and open source.

| Dependency | Version | Licence |
| --- | --- | --- |
| `@opencode/plugin` | 2.5.1 (pinned) | MIT |
| `marked` | 18 | MIT |
| `DOMPurify` | 3 | MPL-2.0 OR Apache-2.0 |
| `solid-js` (provided by the host at runtime) | 1.9 | MIT |
| `vite` + `vite-plugin-solid` (dev) | 7 / 2.11 | MIT |
| `typescript` (dev) | 5.6 | Apache-2.0 |
| `vitest` (dev) | 3 | MIT |

## 6. Tests

`npm test` runs the vitest suite:

- `paneState.test.ts` — pane logic: listing, hidden files, filter, cursor clamping, selection, history back/forward, up navigation, error surfacing, detail loading.
- `pure.test.ts` — CSV/TSV parsing (quotes, escapes), highlighter escaping and token classes, viewer kind detection, fuzzy scoring.
- `components.test.tsx` — component tests over a mocked GUI SDK (happy-dom): dual-pane listing and git markers, cursor/selection keys, F8 confirm-and-delete, search grouping, quick-open filtering, quick-view preview.

## 7. Notes and limitations

- The GUI API (`@opencode/plugin/gui`) is **experimental** and may change between app versions; the dependency is pinned to 2.5.1. If a future app version breaks the plugin, the fix is usually a version bump.
- The GUI bundle is ~2.7 MB (376 kB gzip) because Shiki grammars are inlined; the app loads it once per window.
- CSV viewers truncate at 1000 rows and hex at 64 KiB; the text viewer is virtualized and has no line cap.
- `fsWriteText` writes utf-8 family encodings only; windows-1252 files open read-only.
- Delete is behind a confirmation dialog; with the recycle-bin setting on, deletions go to the Windows recycle bin (permanent otherwise).
- The Windows drive list shells out to PowerShell once per 30 s (cached); if PowerShell is unavailable it falls back to parallel stat probes.
- Content search skips binaries and huge files; results are capped.

## License

MIT — see [LICENSE](LICENSE).