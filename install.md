# Install guide

This guide installs **OpenCodeExplorerExtension** in OpenCode Desktop on Windows, macOS or Linux.
Llegeix aquesta guia en [Català](install.ca.md).

## Requirements

- **OpenCode Desktop 2.4.x** (tested with 2.4.5). The GUI API is experimental; other versions may or may not work.
- **Node.js ≥ 20** with npm — needed to install the plugin's dependencies. The repository ships a prebuilt GUI bundle, so you do not need to build anything.

## 1. Download the repository

```sh
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
```

Or click **Code → Download ZIP** on the repository page and unzip it.

Pick a permanent location: the folder must stay where it is, because OpenCode loads the plugin from that path.

## 2. Install the dependencies

```sh
cd OpenCodeExplorerExtension
npm install
```

That is all: the GUI bundle (`dist/gui-experimental.cjs`) is already included. You only need `npm run build` if you modify the sources.

## 3. Register the plugin in OpenCode

Edit the OpenCode config file:

- **Windows**: `C:\Users\<you>\.config\opencode\opencode.json`
- **macOS / Linux**: `~/.config/opencode/opencode.json`

Add the plugin to the `plugins` array (use forward slashes, or escaped backslashes, in the path):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    { "package": "C:/Users/<you>/OpenCodeExplorerExtension", "options": {} }
  ]
}
```

If the file already lists other plugins, just append the entry to the existing array. The desktop app only reads `opencode.json` / `opencode.jsonc` (not `cli.json`).

## 4. Restart and verify

- Config changes are hot-reloaded; if the plugin does not show up, restart OpenCode Desktop.
- **Settings › Extensions › Plugins**: `personal-tools` should be listed and active.
- Side panel: the **Explorer** tab (or `Ctrl+Shift+E`) and the **Git** tab (`Ctrl+Shift+G`).
- The panel **«+» menu → Open a file in the viewer…** opens any file from the system.
- Click any file in the Explorer to open it in the Viewer.

## Update

```sh
git pull
npm install
```

The prebuilt bundle is updated by `git pull`; run `npm install` as well in case dependencies changed.

## Uninstall

Remove the plugin entry from `opencode.json` (restart the app if needed), then delete the folder.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| The plugin does not show up | Check the server log (`~/.local/share/opencode/log/opencode.log`) and Settings › Extensions › Plugins; make sure the path in `opencode.json` is correct and the folder exists |
| The panels do not appear | The GUI API is experimental: make sure the app version matches the pinned `@opencode/plugin` version (2.4.5 in `package.json`); try restarting the app |
| The Explorer does not load | The session must be in a valid project directory; use the refresh button. In Computer mode, the server process must be able to read the paths |
| A file does not open or looks truncated | Very large files exceed the viewer limits (text 4 MiB, bytes 16 MiB); use «Open with the default app» from the viewer toolbar or the context menu |
| The `open_file` agent tool opens nothing | The GUI subscribes to the RPC event at startup; if the server restarted, open a new window |
