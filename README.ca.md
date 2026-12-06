# OpenCodeExplorerExtension

[English](README.md) · **Català**  
📥 [**Guia d'instal·lació**](install.ca.md) — fes-lo funcionar a l'OpenCode Desktop en minuts, sense cap marketplace

OpenCodeExplorerExtension és un plugin per a l'**OpenCode Desktop** (v2.4.x) que enriqueix l'app amb un explorador general de fitxers, un panell de canvis git, visualitzadors de fitxers de alt nivell (imatge, codi, Markdown, binari, CSV/TSV, multimèdia, PDF/HTML) i eines per a l'agent d'IA — tot dins del panell lateral de l'app.

Tot s'executa localment: els fitxers es llegeixen a través de l'API del servidor OpenCode. El plugin no fa servir serveis externs i no necessita claus d'API, comptes ni subscripcions.

## Instal·lació

Vols provar-ho? El plugin es distribueix des d'aquest repositori: el clones, instal·les les dependències i el registres al fitxer de configuració de l'OpenCode. Les instruccions pas a pas (clonar, instal·lar, configurar, verificar, actualitzar, desinstal·lar i resoldre problemes) són a **[install.ca.md](install.ca.md)** — disponible en [Català](install.ca.md) i [English](install.md).

En resum:

```sh
git clone https://github.com/elricdog/OpenCodeExplorerExtension.git
cd OpenCodeExplorerExtension
npm install
```

Després afegeix el plugin a `~/.config/opencode/opencode.json` (mira la guia).

## Dóna suport al projecte

OpenCodeExplorerExtension és lliure i de codi obert. Si t'agrada i vols donar suport al seu desenvolupament, pots invitar l'autor a un cafè:

[![PayPal](https://img.shields.io/badge/PayPal-Donaci%C3%B3-00457C?logo=paypal&logoColor=white)](https://paypal.me/elricdog) [![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-Donaci%C3%B3-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/elricdog)

## 1. Resum de funcions

| Àrea | Què fa |
| --- | --- |
| Explorador — Projecte | Arbre del directori del projecte amb càrrega per directori, marcadors de canvis git i cerca de fitxers (debounced) |
| Explorador — Ordinador | Explorador general de tot el sistema: llista d'unitats a Windows (PowerShell `DriveInfo`, amb reserva per stat), arrel `/` a la resta de sistemes, navegació «puja un nivell», entrades «..» (pare) i drecera a l'arrel al capdamunt de cada llista, barra de ruta escripturable, commutador de fitxers amagats i refresc; fins a 2000 entrades per directori amb avís de truncament. Les llistes alternen entre vista de llista clàssica i **vista de galeria** amb miniatures per a imatges (i SVG) i icones grans del tipus de fitxer amb distintor d'extensió per a la resta. A la vista de llista, un **commutador de detalls** afegeix una segona línia per entrades amb mida, dates de modificació/creació i l'atribut de només lectura (detalls complets al tooltip). El botó «Inici» obre la carpeta d'inici configurada (Settings › Personal Tools) o, per defecte, la carpeta del projecte de la sessió actual. Les carpetes favorites viuen en un desplegable (botó pin) al costat d'«Inici», amb un diàleg de gestió complet: afegir per ruta o la carpeta actual, reanomenar, reordenar i eliminar. La llista admet navegació de teclat (↑↓ / Inici / Fi, Enter obre, cerca per nom mentre escric); les miniatures de la galeria es guarden en caché (LRU, clau ruta + mida + mtime), per tant tornar a una carpeta és instantani |
| Integració amb l'explorador | Un clic en un fitxer l'obre al Visualitzador; el menú contextual ofereix: obre al visualitzador, obre al visor natiu, adjunta al prompt, obre amb l'app predeterminada, obre a l'editor, **fixa/desfixa el fitxer**, copia la ruta i mostra al gestor de fitxers. Les carpetes es poden marcar/desmarcar com a favorites des del menú contextual, i l'explorador recorda la carpeta actual encara que s'obri un fitxer al visualitzador |
| Obertura ràpida i recents | Una pestanya lateral **Obertura ràpida** (`Ctrl+Shift+O`): cerca fuzzy pels fitxers del workspace (la cerca pròpia de l'app, navegació ↑↓/Enter/Esc). Amb la consulta buida llista els **fitxers fixats** i els **fitxers oberts recentment** (els últims 20, registrats cada vegada que el visualitzador carrega un fitxer); cada fila es pot fixar/desfixar al lloc |
| Cerca de contingut | Una pestanya lateral **Cerca** (`Ctrl+Shift+F`): cerca plana o regex pels fitxers de text del projecte (els binaris s'ometen), amb commutador de majúscures i resultats agrupats per fitxer amb previsualitzacions ressaltades — clicar un resultat obre el fitxer al Visualitzador a aquesta línia |
| Diff i historial git | Quan un fitxer té canvis sense comitejar, el Visualitzador ofereix un **diff** contra `HEAD` en vista unificada o dividida (els fitxers no seguit es renderitzen com a addicions pures); un desplegable d'**historial** llista els commits del fitxer (`git log --follow`) i compara l'arbre de treball amb qualsevol d'ells; **troba referències** preomple la cerca de contingut amb l'arrel del nom del fitxer |
| Navegació al visualitzador | **Migolles de pa** sota la barra d'eines: cada segment obre la seva carpeta a l'Explorador (mode Ordinador). Botons de **fitxer anterior / següent** i un desplegable amb totes les pestanyes obertes del visualitzador. Els fitxers es poden fixar des de la barra d'eines; l'eina `open_file` de l'agent accepta una `line` opcional per focusar una línia. **Compara amb…** fa el diff del fitxer contra qualsevol segon fitxer (`git diff --no-index`, sense repositori); la **vista dividida** renderitza dos visualitzadors al costat (el panell s'amplia i es restaura en sortir) |
| Panell Git | Llista de fitxers canviats de la sessió amb estats (afegit / modificat / eliminat), recomptes +/− i un botó per obrir la revisió nativa |
| Visualitzador d'imatges | Basat en canvas: zoom cap al cursor, pan, ajusta / amplada / alçada / 100%, rotació i volts, inspector de píxels (RGB / HEX / α sota el cursor, clic per copiar), filtres de brillantor / contrast / saturació, grisos i inversions, graella de terços, fons (escacs / fosc / clar) i suavitzat; **panell de metadades** (EXIF JPEG — càmera, exposició, ISO, GPS… — i chunks de text / informació PNG); barra d'informació amb dimensions, mida, MIME, zoom i rotació |
| Visualitzador de codi i text | Ressaltat sintàctic propi per a ~20 llenguatges, números de línia, línia activa, cerca dins el fitxer (Ctrl+F: anterior / següent, recompte, majúscules, expressions regulars), **vés a la línia (Ctrl+G)**, **desplegable d'esquema del codi** (funcions / classes / tipus amb salt a la línia), **imports relatius clicables** (resolen i obren el fitxer importat), ajust de línia, mida de lletra, copia-ho tot i barra d'informació (llenguatge, línies, caràcters, codificació, truncament) |
| Visualitzador Markdown | Renderitzat amb `marked` + `DOMPurify`: taules GFM, llistes de tasques, ratllat; vista renderitzat / codi font, índex de continguts, imatges relatives carregades del disc, blocs de codi amb ressaltat i gestió intel·ligent d'enllaços (àncores, externs, relatius) |
| Visualitzador binari | Volcat hexadecimal amb offsets i panell ASCII, vista de cadenes (seqüències imprimibles), **vista d'estructura** (chunks PNG amb càrregues de text, capçaleres ELF / program headers / seccions amb noms), cerca de bytes, detecció de tipus per signatura màgica (PNG, JPEG, ZIP, ELF, PE, PDF, SQLite, MP4, …), entropia de Shannon com a pista de xifrat / empaquetat i càrrega per trams fins a 4 MiB |
| Visualitzador JSON | Arbre plegable amb expandir / plegar-ho tot i còpia, **cerca dins l'arbre** (coincidències ressaltades, ancestres autoexpandits, recompte) i **còpia de la ruta del node** (estil JSONPath `$.a.b[0]`) per fila; si el JSON no és vàlid, mostra el text cru amb ressaltat |
| Visualitzador Office | Previsualització aproximada de docx / pptx / xlsx (descomprimits al navegador): paràgrafs del document, text de les diapositives i graella de fulls de càlcul amb selector de full — sense format |
| Visualitzador de fonts | Renderitza el text d'exemple amb el propre tipus de lletra (API FontFace), amb mida ajustable i exemple personalitzable |
| Visualitzador d'arxius | Llistat d'arxius ZIP (zip, jar, war, apk) directament des del directori central: nom, mides, mètode i data; ZIP64 suportat |
| Visualitzador de taules | CSV / TSV amb capçalera fixa, delimitador automanual o manual, anàlisi conscient de cometes, còpia de cel·la amb un clic, **ordenació per columna** (conscient de nombres, asc → desc → off) i **estadístiques numèriques** de la columna ordenada (mín / màx / mitjana / recompte) |
| Visualitzador multimèdia | Reproductors natius d'àudio i vídeo amb informació (durada, dimensions); marc integrat per a PDF / HTML (l'HTML es renderitza sense scripts) |
| Ordres i dreceres | Paleta d'ordres: *mostra/amaga l'Explorador* (`Ctrl+Shift+E`), *mostra/amaga el panell Git* (`Ctrl+Shift+G`), *obre un fitxer ràpid…* (`Ctrl+Shift+O`), *cerca als fitxers…* (`Ctrl+Shift+F`), *obre un fitxer al visualitzador…* (selector de fitxers del sistema, selecció múltiple) i *mostra el projecte al gestor de fitxers*; el menú «+» del panell les repeteix; les dreceres es poden reassignar a Settings › Shortcuts |
| Configuració | Pàgina pròpia (*Eines personals*): mostrar recomptes de canvis, app editora externa, carpeta d'inici, mida de lletra del visualitzador i ajust de línia |
| Eines per a l'agent | `project_tree`: arbre compacte del projecte (carpetes primer, soroll comú omès, profunditat configurable). `open_file`: obre un fitxer del projecte al panell Visualitzador via un esdeveniment RPC; accepta una `line` opcional (base 1) per focusar una línia |

El plugin es registra amb la ID `personal-tools` (visible a Settings › Extensions › Plugins) i la seva interfície està disponible en anglès i català.

## 2. Stack tecnològic

| Aspecte | Elecció |
| --- | --- |
| Llenguatge | TypeScript 5.6 |
| GUI | Solid JS, a través de l'API experimental `@opencode/plugin/gui` (fixada a 2.4.5, la versió de l'app provada) |
| Servidor | API de servidor `@opencode/plugin`: eines d'agent + mètodes RPC |
| Build | Vite 8 amb el preset `gui()` de `@opencode/plugin/gui/vite` |
| Markdown | `marked` 18 + `DOMPurify` 3 (inclosos inline al bundle GUI) |
| Ressaltat sintàctic | Tokenitzador propi de regles sticky (~20 llenguatges, zero dependències pesades) |
| Accés a fitxers | RPC de servidor (`fsList`, `fsStat`, `fsReadText`, `fsReadBytes`): la finestra GUI no té accés directe al sistema de fitxers |

### Estructura del projecte

```
OpenCodeExplorerExtension/
├── package.json              # exports: "." (servidor), "./rpc" (contracte), "./gui-experimental" (bundle GUI)
├── vite.config.ts            # preset gui()
├── tsconfig.json
├── dist/
│   └── gui-experimental.cjs  # bundle GUI precompilat (commitejat; regenera amb npm run build)
├── src/
│   ├── index.ts              # servidor: eines d'agent + mètodes RPC
│   ├── rpc.ts                # contracte RPC compartit (esquemes)
│   ├── gui.tsx               # entrada del bundle GUI
│   └── gui/
│       ├── definition.ts     # i18n (en / ca) + store de preferències
│       ├── window.tsx        # setup: panells, ordres, menús, settings, esdeveniment RPC
│       ├── opener.ts         # utilitats de rutes i pestanyes del visualitzador
│       ├── explorer.tsx      # vista Explorador (projecte / ordinador, cerca, menú contextual)
│       ├── tree.tsx          # component d'arbre recursiu
│       ├── git.tsx           # vista Git
│       ├── settings.tsx      # pàgina de settings
│       ├── viewer/           # els visualitzadors: index, kind, load, highlight,
│       │                     # image, code, markdown, binary, table, media,
│       │                     # json, font, office, zip
│       └── styles.css        # estils, injectats pel registre Style
└── test/
    └── smoke.cjs             # smoke test del bundle compilat amb mocks
```

## 3. Compilar des del codi font

Requisits: Node.js ≥ 20 (provat amb Node 24) i npm.

```sh
npm install
npm run build        # compila dist/gui-experimental.cjs
npm run watch        # build en viu (recarrega el plugin a les finestres obertes)
npm run typecheck    # tsc --noEmit
node test/smoke.cjs  # smoke test del bundle compilat
```

El repositori inclou el **bundle GUI precompilat**, així que després de `npm install` el plugin funciona sense compilar. Torna a compilar (`npm run build`) després de qualsevol canvi sota `src/`.

## 4. Contracte RPC

| Mètode / esdeveniment | Per a què serveix | Límits |
| --- | --- | --- |
| `openFile` (esdeveniment) | La GUI obre un fitxer del projecte al panell Visualitzador; la `line` opcional focusat una línia | — |
| `fsList` | Llista d'unitats o entrades d'un directori absolut | 2000 entrades per directori |
| `fsStat` | Mida, data de modificació i tipus d'una ruta | — |
| `fsReadText` | Text amb detecció de codificació (BOM, UTF-8 estricte, reserva windows-1252, NUL → binari) | 2 MiB per defecte, màxim 16 MiB |
| `fsReadBytes` | Tram de bytes en base64 amb desplaçament i límit (imatges, binaris, multimèdia) | 256 KiB per defecte, màxim 16 MiB |
| `fsDetails` | Mida, dates i atributs de molts camins (files de detalls de l'explorador) | 2000 camins per crida |
| `searchInFiles` | Cerca de text en un directori (pla o regex, sensibilitat de majúscules); s'ometen binaris i fitxers grans | 500 resultats, 5000 fitxers, 2 MiB per fitxer |
| `gitDiff` | Diff unificat d'un fitxer contra `HEAD` (per defecte) o un commit; fitxers no seguit com a addicions pures; `otherPath` compara dos fitxers qualsevol (`--no-index`) | 2 MiB / 4000 línies |
| `gitFileHistory` | Historial de commits d'un fitxer (`git log --follow`) | 100 commits per crida |

## 5. Dependències de tercers i llicències

Totes les dependències són lliures i de codi obert.

| Dependència | Versió | Llicència |
| --- | --- | --- |
| `@opencode/plugin` | 2.4.5 (fixada) | MIT |
| `marked` | 18.4 | MIT |
| `DOMPurify` | 3.5 | MPL-2.0 OR Apache-2.0 |
| `fflate` | 0.8 | MIT |
| `solid-js` (el host el proveeix en temps d'execució) | 1.9 | MIT |
| `vite` + `vite-plugin-solid` (dev) | 8.4 / 2.11 | MIT |
| `typescript` (dev) | 5.6 | Apache-2.0 |

## 6. Proves

`test/smoke.cjs` carrega el bundle compilat contra un host GUI simulat i verifica la superfície de registre: exports (plugin, i18n en / ca), store de preferències, registre d'estil, els dos panells laterals i les seves llistes de pestanyes, les sis ordres, els cinc items de menú, la pàgina de settings, la subscripció RPC, l'enrutament `openFile` → visualitzador i els comportaments de les ordres.

`test/parse-fase3.ts` cobreix els mòduls de parseig purs (esquema de codi, metadades PNG/JPEG, estructura PNG/ELF) amb fixtures creades a mà; s'executa directament amb Node mitjançant type stripping (Node ≥ 23.6).

```sh
node test/smoke.cjs
node test/parse-fase3.ts
```

## 7. Notes i limitacions

- L'API GUI (`@opencode/plugin/gui`) és **experimental** i pot canviar entre versions de l'app; la dependència està fixada a 2.4.5. Si una versió futura trenca el plugin, la solució sol ser Actualitzar la versió.
- Els visualitzadors tallen fitxers molt grans (text 4 MiB, bytes 16 MiB, hex 4 MiB, codi 3000 línies, CSV 1000 files); usa «Obre amb l'app predeterminada» per a fitxers més grans.
- La cerca dins el fitxer és per línies (les expressions regulars no travessen línies).
- La llista d'unitats de Windows crida PowerShell un cop per 30 s (amb caché); si PowerShell no està disponible, usa sondes stat en paral·lel.

## Llicència

MIT — mira [LICENSE](LICENSE).
