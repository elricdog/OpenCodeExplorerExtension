# OpenCode Explorer

[English](README.md) · **Català**
📥 [**Guia d'instal·lació**](install.ca.md) — poses-ho en marxa a OpenCode Desktop en minuts, sense marketplace

**Instal·lació ràpida** — una comanda, sense construir res:

```
# Windows (PowerShell)
irm https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.ps1 | iex

# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.sh | bash
```

Prefereixes una IA? [Enganxa-li aquesta instrucció](install.ca.md#instal·lació-en-una-comanda-recomanat).

OpenCode Explorer és un **gestor dual-panell de fitxers** per OpenCode Desktop (i rebrands com el SMIOpenCode), en l'estil de Total Commander i Midnight Commander: dos panells independents amb cursor i selecció múltiple, teclat estilo Total Commander, operacions de fitxers (copiar, moure, reanomenar, crear carpeta, eliminar), visors de fitxers de alt nivell (codi, Markdown, imatge, CSV, JSON, binari) i tools per l'agent d'IA — tot dins del panell lateral de l'app.

Tot s'executa localment: els fitxers es llegeixen a través de l'API del servidor OpenCode. El plugin no usa serveis externs i no necessita claus d'API, comptes ni subscripcions.

## Captures de pantalla

| **Gestor dual-panell** — dos panells independents amb columnes nom/mida/data, barra de camí, historial per panell i filtre ràpid; marcadors de canvis git (aquí `U` sobre un fitxer no seguit). |
| --- |
| ![Gestor dual-panell](docs/screenshots/03-manager.png) |
| **Vista ràpida (F3)** — franja de previsualització sota els panells amb la capçalera de text del fitxer del cursor. |
| --- |
| ![Vista ràpida](docs/screenshots/04-quickview.png) |
| **Cerca de contingut (Ctrl+Shift+G)** — coincidències agrupades per fitxer amb números de línia i previsualitzacions ressaltades; barra d'estat amb recomptes. |
| --- |
| ![Cerca de contingut](docs/screenshots/05-search.png) |
| **Obertura ràpida (Ctrl+Shift+U)** — cerca difusa sobre els fitxers del projecte (`mngr` troba `src/gui/manager.tsx`). |
| --- |
| ![Obertura ràpida](docs/screenshots/06-quickopen.png) |
| **Visor de codi** — el panell del visor obre un fitxer en la seva pestanya: numeració de línies, ressaltat de sintaxi i barra d'informació (llenguatge, línies, codificació, mida). La barra de pestanyes també manté la pestanya Fitxers. |
| --- |
| ![Visor de codi](docs/screenshots/02-viewer.png) |

## 1. Resum de funcions

| Àmbit | Què fa |
| --- | --- |
| Panells duals | Dos llistats independents (esq./dret.) de qualsevol carpeta o unitat; el panell actiu queda ressaltat; `Tab` els alterna |
| Llistat | Columnes estilo Total Commander (nom, mida, data), carpetes primer, marcadors de canvis git (M/A/D/U/R), interruptor de fitxers ocults a settings |
| Cursor i selecció | Cursor amb fletxes/PgUp/PgDn/Home/End; `Espai`/`Ins` marca la selecció i baixa; `Ctrl+A` marca tot; `Ctrl`/`Shift`+clic per selecció puntual/rang; salt per nom en escriure |
| Navegació | `Enter` obre (la carpeta hi entra, el fitxer s'obre al visor), `Retrocés` puja, historial per panell (`Alt+←`/`Alt+→`), llista d'unitats, botons d'inici i pujar, barra de camí editable |
| Filtre ràpid | Filtra incremental per panell (caixa «Filtre…»); `Esc` el neteja |
| Operacions de fitxers | `F5` copia a l'altre panell, `F6` mou a l'altre panell (reanomena si és la mateixa carpeta), `F7` nova carpeta, `F8`/`Supr` elimina — sempre darrere del diàleg de confirmació natiu de l'app, amb resultats per element |
| Vista ràpida | `F3` commuta una franja de previsualització sota els panells: capçalera de text o miniatura d'imatge de l'element del cursor |
| Barres d'eines | Cada panell té una barra de botons (nova carpeta, copiar, moure, eliminar, editar, vista ràpida, refrescar, ocults, ajuda) i un divisor arrossegable entre panells |
| Menú contextual | El clic dret obre un menú estilo Windows: obrir, editar, vista ràpida, copiar/retallar/enganxar (portapapers intern), reanomenar, eliminar, propietats, diff git, obrir amb l'app per defecte, mostra a l'Explorador |
| Edició | `F4` converteix els visors de text i hex en editors: `Ctrl+S` desa amb guard de conflicte per mtime i preservació d'encoding/BOM; un botó obre l'editor extern configurat |
| Visors | Una pestanya per fitxer obert: codi/text (ressaltat Shiki, línies virtualitzades, cerca, anar a línia, ajust, mida de lletra, còpia), Markdown (GFM, sanititzat), imatge (ajust/100%), CSV/TSV (taula), JSON (bonificat), binari (abocament hex amb panell ASCII i editor de bytes) |
| Ajuda | `F1`, el botó `?` de la barra d'eines o el menú del panell obren una finestra flotant d'ajuda: TOC, cerca i taules de teclat en anglès/català |
| Cerca | `Ctrl+Shift+G`: cerca de contingut al projecte (plana, regex, sensibilitat a majúscules) amb grups per fitxer i previsualitzacions ressaltades; el clic obre el fitxer |
| Obertura ràpida | `Ctrl+Shift+U`: cerca difusa sobre els fitxers del projecte |
| Git | Marcadors de canvis als dos panells des de `git status`; la revisió pròpia de l'app continua disponible per als diffs |
| Tools d'agent | `project_tree` (arbre compacte del projecte) i `open_file` (obre un fitxer al panell del visor, línia opcional) |
| Comandes | `Ctrl+Shift+E` commuta el panell de fitxers; `Ctrl+Shift+G` cerca; `Ctrl+Shift+U` obertura ràpida; `F1` ajuda; `F2` reanomena; `F4` edita; `Ctrl+C`/`X`/`V` portapapers intern (l'app es queda `Ctrl+Shift+F`/`Ctrl+Shift+O`/`Ctrl+Shift+P`); totes també al menú **+** del panell i reassignables a Settings › Shortcuts |
| Settings | Pàgina pròpia: fitxers ocults, editor extern, carpeta d'inici, mida de lletra del visor i ajust de línia |
| Idiomes | Anglès, català i castellà, seguint l'idioma de l'app; les cadenes d'ajuda i UI van clau per idioma perquè els desenvolupadors puguin afegir-ne més |

### Novetats d'aquesta versió (20 millores)

1. **Arrossega i deixa anar entre panells** — arrossega elements a l'altre panell per copiar; `Ctrl`+deixa mou.
2. **Reanomenar en lote** — diàleg amb mode prefix/sufix o regex, previsualització en viu i comptador.
3. **Refresc automàtica** — opcional: els panells es recarreguen cada 5 segons.
4. **Cerca i reemplaça** — reemplaça en un directori amb previsualització per fitxer i còpies `.bak` opcionals.
5. **Mode arbre/plana** — commutació per panell; els arbres són caminades ampliada indentada.
6. **Llista calenta** — panell ★ amb carpetes preferides, fitxers fixats i recents.
7. **Arxius** — llisten members zip/tar i els extren en una carpeta (`tar` del sistema).
8. **Panells sincronitzats** — opcional: l'altre panell segueix la navegació de l'actiu.
9. **Git stage / unstage** — des del menú contextual, en fitxers amb marcador de canvi.
10. **Cerca i reemplaça a l'editor** — la barra de reemplaça reescriu el borrador (F4).
11. **Hex en streaming** — el visor binari carrega trossos addicionals en desplaçar-se més enllà de 64 KiB.
12. **Navegació d'imatges** — anterior/següent entre les imatges de la mateixa carpeta.
13. **Visors multimèdia** — PDF (incrustat), reproductors d'àudio i vídeo.
14. **Export/import de preferències** — copia/enganxa tota la botiga de preferències en JSON.
15. **Desfer** — les operacions copiar/moure són reversibles amb un clic.
16. **Explorador de paperera** — llista la paperera de Windows i restaura elements.
17. **Obrir amb…** — tria l'app (notepad, code, explorer, editor configurat).
18. **Mida de directori** — mida recursiva a demanda des del menú contextual.
19. **Cercador de duplicats** — agrupa fitxers per mida i hash sha256.
20. **Accessibilitat** — rols i etiquetes ARIA a files/llistats, estat aria-selected.

### Refinaments (batches posteriors)

- Llistat de panell i dump hex virtualitzats: directoris i binaris grans van fluïds.
- Mode arbre col·lapsable (＋/－, `Num+`/`Num-`), drag & drop sobre carpetes, confirmació de sobreescriptura en col·lisions.
- Detecció de col·lisions al reanomenar en lote; `Ctrl+F` a l'editor; cerca al visor JSON; botons de zoom i EXIF (orientació/data) a imatges; còpia hex.
- Pin (★) a quick open i `Ctrl+P`; botons de treure a la hotlist; `Alt+S` mida de carpeta; «Copiar a… / Moure a…» amb prompt de destinació.
- Avís de llistat truncat, tolerància de camins entre cometes a la barra de camí, anells de focus visibles, interruptors de settings per refresc automàtic i sincronització.
- Filtre glob a la cerca de contingut; capçalera hex al quick view per a binaris; conserva l'extensió al reanomenar en lote; accions eliminar/moure per grup de duplicats; taula de continguts al visor Markdown.
- Un harness visual (`harness/`) executa la GUI real en un navegador amb un context simulat per a la revisió a nivell de píxel.

## 2. Stack tecnològic

| Aspecte | Elecció |
| --- | --- |
| Llenguatge | TypeScript 5.6 |
| GUI | Solid JS, a través de l'API experimental `@opencode/plugin/gui` (pinjada a 2.5.1) |
| Servidor | API de servidor `@opencode/plugin`: tools d'agent + mètodes RPC |
| Build | Vite 7 amb el preset `gui()` de `@opencode/plugin/gui/vite` |
| Markdown | `marked` + `DOMPurify` |
| Ressaltat de sintaxi | Tokenitzador propi de regles enganxades (~zero dependències pesades) |
| Accés a fitxers | RPC de servidor (`fsList`, `fsStat`, `fsReadText`, `fsReadBytes`, `fsDetails`, `fsCopy`, `fsMove`, `fsDelete`, `fsMkdir`, `fsRename`, `searchInFiles`, `projectFiles`, `gitStatus`): la finestra GUI no té accés directe al sistema de fitxers |

L'estructura del projecte i el contracte RPC són els mateixos que el README en anglès (seccions 3 i 4).

## 3. Construir des del codi font

Requisits: Node.js ≥ 20 i npm.

```
npm install
npm run build        # compila dist/gui-experimental.cjs
npm run watch        # build en mode watch (recarrega el plugin en calent)
npm run typecheck    # tsc --noEmit
npm test             # testos unitaris vitest
```

El repo inclou el **bundle GUI preconstruït**, així que després de `npm install` el plugin funciona sense construir. Recompila (`npm run build`) després de canviar qualsevol cosa sota `src/`.

## 4. Dependencies de tercers i llicències

Totes les dependències són lliures i de codi obert: `@opencode/plugin` 2.5.1 (MIT), `marked` 18 (MIT), `DOMPurify` 3 (MPL-2.0 OR Apache-2.0), `solid-js` 1.9 (MIT, proveït per l'app), `vite` + `vite-plugin-solid` (dev, MIT), `typescript` 5.6 (dev, Apache-2.0), `vitest` 3 (dev, MIT).

## 5. Testos

`npm test` executa la suite vitest:

- `paneState.test.ts` — lògica dels panells: llistat, fitxers ocults, filtre, clamp del cursor, selecció, historial enrere/endavant, navegació amunt, errors, càrrega de detalls.
- `pure.test.ts` — parsing CSV/TSV (comes, escapes), escapat del ressaltador i classes de tokens, detecció de tipus de visor, puntuació difusa.
- `components.test.tsx` — testos de components amb un SDK GUI mockat (happy-dom): llistat dual-panell i marcadors git, tecles de cursor/selecció, F8 amb confirmació, agrupació de la cerca, filtre de l'obertura ràpida, previsualització de la vista ràpida.

## 6. Notes i limitacions

- L'API GUI (`@opencode/plugin/gui`) és **experimental** i pot canviar entre versions de l'app; la dependència està pinjada a 2.5.1.
- El bundle GUI fa ~2,7 MB (376 kB gzip) perquè les gramàtiques de Shiki van incloses; l'app el carrega una vegada per finestra.
- Els visors de CSV tallen a 1000 files i l'hex a 64 KiB; el visor de text és virtualitzat i no té límit de línies.
- `fsWriteText` només escriu codificacions de la família utf-8; els fitxers windows-1252 s'obren només lectura.
- Eliminar és **permanent** (sense paperera), sempre darrere d'un diàleg de confirmació.
- La cerca de contingut salta binaris i fitxers enormes; els resultats tenen límit.

## Llicència

MIT — vegeu [LICENSE](LICENSE).