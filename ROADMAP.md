# Roadmap

Goal: let users examine the files of a session **very quickly, without leaving OpenCode**.

Legend: `[x]` done · `[ ]` planned.

## Phase 1 — Quick actions

- [x] **1.1 Quick Open** (`mod+shift+o`): panel tab with fuzzy file search (app's fuzzy workspace search), keyboard navigation (↑↓/Enter/Esc), opens in the Viewer.
- [x] **1.2 Recent files**: persisted list (max 20, newest first), recorded whenever the viewer loads a file; shown in Quick Open when the query is empty.
- [x] **1.3 Go to line**: `Ctrl+G` in the code viewer + `line` parameter in the `open_file` agent tool → scroll to the line, flash highlight, active line.
- [x] **1.4 Breadcrumbs**: clickable path segments under the viewer toolbar → opens the folder in the Explorer (computer mode).
- [x] **1.5 Viewer tab switcher**: previous/next buttons + dropdown of the open viewer tabs.

## Phase 2 — Session & git context

- [x] **2.1 Git diff viewer**: «Diff» button in the viewer when the file has changes (from the `Changes` contract); unified/split rendering against HEAD; untracked files rendered as pure additions.
- [x] **2.2 Content search**: `searchInFiles` RPC (text files only, binaries skipped); «Search» panel tab (`mod+shift+f`) with grouped results and line previews → click opens the viewer at that line.
- [x] **2.3 File history**: `gitFileHistory` RPC; «History» button in the viewer → commit list (hash, date, subject); clicking a commit diffs the file against it.
- [x] **2.4 Find references**: viewer action that prefills the content search with the current file's stem.

## Phase 3 — Examination depth

- [x] **3.1 Code outline**: per-language symbol dropdown (functions, classes, definitions) with click-to-jump.
- [x] **3.2 Image metadata**: JPEG EXIF + PNG `tEXt`/`iTXt` chunks panel in the image viewer.
- [x] **3.3 CSV**: column sorting (numeric-aware) + numeric statistics (min/max/mean/count).
- [x] **3.4 JSON**: search inside the tree + copy node path (JSONPath-style).
- [x] **3.5 Clickable imports**: import path strings in the code viewer open the resolved file on click.
- [x] **3.6 Binary structure**: PNG chunks / ELF sections views on top of the hex dump.

## Phase 4 — Polish & performance

- [ ] **4.1 Thumbnail cache**: LRU cache (keyed by path+size+mtime) for gallery thumbnails.
- [ ] **4.2 Keyboard navigation**: arrows / Enter / type-ahead in the explorer lists.
- [ ] **4.3 Pinned files**: pin/unpin from the file context menu, the viewer toolbar and Quick Open.
- [ ] **4.4 Compare with…**: pick a second file → diff via `git diff --no-index`.
- [ ] **4.5 Split view**: two viewers side by side (panel widened with `layout.side.resize`).

## Decisions

- **Diff base**: working tree vs `HEAD` (covers staged + unstaged in one view); untracked files are rendered as pure additions; history diffs target a specific commit.
- **Content search**: text files only (binaries are skipped via NUL detection); ignored directories follow the same list as `project_tree`.
- **Quick Open** uses the app's own fuzzy workspace search (`screen.file.search`), so no server-side project walk is needed.
