# Guia d'instal·lació

Aquesta guia instal·la l'**OpenCodeExplorerExtension** a l'OpenCode Desktop a Windows, macOS o Linux.
Read this guide in [English](install.md).

## Requisits

- **OpenCode Desktop 2.4.x** (provat amb la 2.4.5). L'API GUI és experimental; altres versions poden funcionar o no.
- **Node.js ≥ 20** amb npm — cal per instal·lar les dependències del plugin. El repositori inclou un bundle GUI precompilat, així que no cal compilar res.

## 1. Baixa el repositori

```sh
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
```

O prem **Code → Download ZIP** a la pàgina del repositori i descomprimeix-lo.

Tria una ubicació permanent: la carpeta ha de quedar on és, perquè l'OpenCode carrega el plugin des d'aquella ruta.

## 2. Instal·la les dependències

```sh
cd OpenCodeExplorerExtension
npm install
```

Això és tot: el bundle GUI (`dist/gui-experimental.cjs`) ja està inclòs. Només cal `npm run build` si modifiques els codis font.

## 3. Registra el plugin a l'OpenCode

Edita el fitxer de configuració de l'OpenCode:

- **Windows**: `C:\Users\<usuari>\.config\opencode\opencode.json`
- **macOS / Linux**: `~/.config/opencode/opencode.json`

Afegeix el plugin a l'array `plugins` (usa barres inclinades, o barres invertides escapades, a la ruta):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    { "package": "C:/Users/<usuari>/OpenCodeExplorerExtension", "options": {} }
  ]
}
```

Si el fitxer ja llista altres plugins, afegeix l'entrada a l'array existent. L'app d'escriptori només llegeix `opencode.json` / `opencode.jsonc` (no `cli.json`).

## 4. Reinicia i verifica

- Els canvis de configuració es recarreguen en viu; si el plugin no apareix, reinicia l'OpenCode Desktop.
- **Settings › Extensions › Plugins**: hi hauria de aparèixer `personal-tools` i estar actiu.
- Panell lateral: la pestanya **Explorador** (o `Ctrl+Shift+E`) i la pestanya **Git** (`Ctrl+Shift+G`).
- El menú **«+» del panell → Obre un fitxer al visualitzador…** obre qualsevol fitxer del sistema.
- Un clic en qualsevol fitxer de l'Explorador l'obre al Visualitzador.

## Actualitzar

```sh
git pull
npm install
```

El bundle precompilat s'actualitza amb `git pull`; executa també `npm install` per si les dependències han canviat.

## Desinstal·lar

Elimina l'entrada del plugin de l'`opencode.json` (reinicia l'app si cal) i després esborra la carpeta.

## Resoldre problemes

| Problema | Què fer |
| --- | --- |
| El plugin no apareix | Mira el log del servidor (`~/.local/share/opencode/log/opencode.log`) i Settings › Extensions › Plugins; comprova que la ruta de l'`opencode.json` sigui correcta i que la carpeta existeixi |
| Els panells no surten | L'API GUI és experimental: comprova que la versió de l'app coincideixi amb la versió fixada de `@opencode/plugin` (2.4.5 al `package.json`); prova de reiniciar l'app |
| L'Explorador no carrega | La sessió ha d'estar en un directori de projecte vàlid; usa el botó de refrescar. En mode Ordinador, el procés del servidor ha de poder llegir les rutes |
| Un fitxer no s'obre o es veu tallat | Els fitxers molt grans superen els límits del visualitzador (text 4 MiB, bytes 16 MiB); usa «Obre amb l'app predeterminada» des de la barra del visualitzador o del menú contextual |
| L'eina d'agent `open_file` no obre res | La GUI s'suscriu a l'esdeveniment RPC en iniciar-se; si el servidor s'ha reiniciat, obre una finestra nova |
