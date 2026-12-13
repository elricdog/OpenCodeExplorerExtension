# Install guide

**English** · [Català](install.ca.md)

This guide gets OpenCode Explorer running in OpenCode Desktop (or a rebrand like SMIOpenCode). No marketplace needed: the plugin loads from this repository.

## One-command install (recommended)

**Windows (PowerShell):**

```
irm https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.ps1 | iex
```

**macOS / Linux:**

```
curl -fsSL https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.sh | bash
```

The script downloads the repo, installs dependencies and registers the plugin in the app config. It is idempotent (safe to re-run to update). Restart the app afterwards.

**Prefer an AI assistant?** Paste this to it:

> Install the OpenCode Explorer plugin for my installed OpenCode Desktop / SMIOpenCode: clone https://github.com/elricdog/OpenCodeExplorerExtension, run `npm install --omit=dev` inside it, then add `{ "package": "<that folder>", "options": {} }` to the `plugins` array of the app's global config (`opencode.jsonc`). Restart the app.

## Requirements

- OpenCode Desktop **V2** (tested against 2.4.x and 2.5.x). Rebrands that ship the same V2 plugin API (SMIOpenCode included) work the same way.
- Node.js ≥ 20 and npm (only to rebuild the GUI bundle from source; the repository ships a prebuilt bundle).

## 1. Get the code

```
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
cd OpenCodeExplorerExtension
npm install
```

`npm install` is optional if you do not plan to modify the sources: the repository ships the prebuilt `dist/gui-experimental.cjs`.

## 2. Register the plugin

OpenCode reads plugins from its **global config file**. Add this repository as a local plugin:

```jsonc
{
  "plugins": [
    {
      "package": "c:/Work/IA/OpenCodeExplorerExtension", // absolute path, forward slashes
      "options": {}
    }
  ]
}
```

Where the global config lives depends on the app:

| App | Global config file |
| --- | --- |
| OpenCode Desktop (official) | `~/.config/opencode/opencode.json(c)` |
| SMIOpenCode and other rebrands | the app's own config directory, e.g. `%APPDATA%\<app-id>\config\opencode.jsonc` (rebrands root config under their `userData`; check the app's docs or its `OPENCODE_CONFIG_DIR`) |

If the file already has a `plugins` array, add the object to it instead of replacing the array.

## 3. Verify

1. Restart OpenCode Desktop (or reload the plugin from **Settings › Extensions › Plugins**).
2. **Settings › Extensions › Plugins** must list **explorer** as active.
3. Press `Ctrl+Shift+E` (or the panel's **+** menu › Files): the dual-pane Files panel opens.

## 4. Update

```
git pull
npm install     # if dependencies changed
npm run build   # regenerate dist/gui-experimental.cjs
```

Rebuilding hot-reloads the plugin in every open window; server-side changes need a server restart.

## 5. Uninstall

Remove the entry from the global config file and restart the app.

## Troubleshooting

- **Plugin listed as failed**: check the app version against the pinned `@opencode/plugin` (2.5.1); the GUI API is experimental and version-sensitive.
- **Panel does not open**: run `npm run build` after changing sources; the window loads the committed bundle.
- **RPC unavailable**: the server loaded the plugin before the files existed; restart the server (or the app).
- **No drive list on Windows**: the drive list uses PowerShell once per 30 s; if it is unavailable the plugin falls back to stat probes.