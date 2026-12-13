# Guia d'instal·lació

[English](install.md) · **Català**

Aquesta guia posa OpenCode Explorer en marxa a OpenCode Desktop (o a un rebrand com el SMIOpenCode). Sense marketplace: el plugin es carrega des d'aquest repositori.

## Instal·lació en una comanda (recomanat)

**Windows (PowerShell):**

```
irm https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.ps1 | iex
```

**macOS / Linux:**

```
curl -fsSL https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.sh | bash
```

L'script baixa el repo, instal·la les dependències i registra el plugin a la configuració de l'app. És idempotent (pots executar-lo una i altra vegada per actualitzar). Reinicia l'app després.

**Prefereix un assistent d'IA?** enganxa-li això:

> Instal·la el plugin OpenCode Explorer al meu OpenCode Desktop / SMIOpenCode ja instal·lat: clona https://github.com/elricdog/OpenCodeExplorerExtension, executa `npm install --omit=dev` a dins, i afegeix `{ "package": "<aquesta carpeta>", "options": {} }` a l'array `plugins` de la configuració global de l'app (`opencode.jsonc`). Reinicia l'app.

## Requisits

- OpenCode Desktop **V2** (provat amb 2.4.x i 2.5.x). Els rebrands que distribueixen la mateixa API de plugins V2 (SMIOpenCode inclòs) funcionen igual.
- Node.js ≥ 20 i npm (només per recompilar el bundle GUI des del codi font; el repo inclou un bundle preconstruït).

## 1. Obtén el codi

```
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
cd OpenCodeExplorerExtension
npm install
```

`npm install` és opcional si no pretens modificar els font: el repo inclou el bundle preconstruït `dist/gui-experimental.cjs`.

## 2. Registra el plugin

OpenCode llegeix els plugins del seu **fitxer de configuració global**. Afegeix aquest repositori com a plugin local:

```jsonc
{
  "plugins": [
    {
      "package": "c:/Work/IA/OpenCodeExplorerExtension", // ruta absoluta, barres positives
      "options": {}
    }
  ]
}
```

On viu la configuració global depèn de l'app:

| App | Fitxer de configuració global |
| --- | --- |
| OpenCode Desktop (oficial) | `~/.config/opencode/opencode.json(c)` |
| SMIOpenCode i altres rebrands | el directori de configuració propi de l'app, p. ex. `%APPDATA%\<app-id>\config\opencode.jsonc` (els rebrands arrelen la config sota el seu `userData`; consulta la documentació de l'app o el seu `OPENCODE_CONFIG_DIR`) |

Si el fitxer ja té un array `plugins`, afegeix-hi l'objecte en lloc de substituir l'array.

## 3. Verifica

1. Reinicia OpenCode Desktop (o recarrega el plugin des de **Settings › Extensions › Plugins**).
2. **Settings › Extensions › Plugins** ha de llistar **explorer** com a actiu.
3. Prem `Ctrl+Shift+E` (o el menú **+** del panell › Fitxers): s'obre el panell dual de fitxers.

## 4. Actualitzar

```
git pull
npm install     # si van canviar les dependències
npm run build   # regenera dist/gui-experimental.cjs
```

Recompilar recarrega el plugin en calent a totes les finestres obertes; els canvis al servidor requereixen reiniciar el servidor.

## 5. Desinstal·lar

Elimina l'entrada del fitxer de configuració global i reinicia l'app.

## Resolució de problemes

- **Plugin llistat com a fallit**: comprova la versió de l'app contra el `@opencode/plugin` pinjat (2.5.1); l'API GUI és experimental i sensible a versions.
- **El panell no s'obre**: executa `npm run build` després de canviar els font; la finestra carrega el bundle comès.
- **RPC unavailable**: el servidor va carregar el plugin abans que existissin els fitxers; reinicia el servidor (o l'app).
- **Sense llista d'unitats a Windows**: la llista d'unitats usa PowerShell un cop per 30 s; si no hi és disponible, el plugin recorre a sondes de stat.