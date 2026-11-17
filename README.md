# Night Desk

A cozy collector's desk at sundown in Three.js: one vintage CRT per project, with live screens driven by project data.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build into ./dist
npm run shots      # Playwright quality-loop screenshots into ./screenshots
```

First time running shots: `npx playwright install chromium`.

## Layout

- `src/data/` — `ProjectAdapter` interface (`getProjects`, `subscribe`) and the mock adapter. The Project Board adapter (claude db capability) goes next to it and is chosen in `createAdapter`.
- `src/scene/` — room blockout, CRT builder (each tube face is a mesh named `screen_<projectId>`), slot layout (7 hero slots, overflow shelf, archive shelf).
- `src/screens/` — per-CRT `CanvasTexture` drawing (active / needs you / waiting / idle / archived) and the CRT shader (barrel curve, scanlines, grille, pulse, HDR glow).
- `src/render/` — hero camera with slow drift, post chain (AO → bloom → ACES → vignette + grain), quality tiers.
- `src/time/` — scene clock (real Amsterdam time) and sky state from suncalc (sun/moon position, palette, city lights).
- `src/world/` — outside the window: sky dome (clouds, stars, moon phase), procedural canal houses, bridge, boats, and a river with planar reflections. The window faces west, so real sunsets happen in it.
- `src/props/` — clickable D20 and viking bobblehead, LED clock, live weather cube (Open-Meteo), keyboard, mug steam, fairy lights, neon sign, books, plant, dust motes.

## Dev URL params

| param | effect |
| --- | --- |
| `?still` | no camera drift, no simulated commits (for screenshots) |
| `?cam=<projectId>` | frame one screen up close |
| `?mock=many` | 10 live + 2 archived projects (overflow + archive shelves) |
| `?quality=low` | force the mobile tier |
| `?stats` | fps counter |
| `?time=17:05` | Amsterdam wall time to start at (or an ISO date) |
| `?speed=600` | time-lapse multiplier |
| `?weather=clear\|partly\|cloudy\|rain` | pin the weather instead of fetching it live |

In dev, `window.__board` is the board store (e.g. `__board.saveProject({ name: 'Tidepool', attention: 'you' }, 'tidepool')` flips a screen live).

## Interaction

- The CRT wall plays **channels** (`src/screens/channels.ts`): the centre tube is the way into the NIGHT//DESK terminal; the other six show generated artwork panned slowly through the CRT shader with VHS glitches and a VCR on-screen display. Click a channel to zoom in (Esc or click again to return); deep link `#<channelId>`.
- Click the **NIGHT//DESK** monitor to open **NIGHT//DESK**, a 90s terminal with the Project Board's full feature set: quests grouped by area (drag to reorder or move between areas), attention filters, search, inspect drawer with GitHub issues/commits/PRs, configure drawer (all fields, colour, archive, delete), scrolls (notes + daily reminder), inbox (capture, promote, remove), vault (unarchive), Claude usage, world clocks, weather, and the Amsterdam schedule. Keyboard: `1-5` views, `/` search, `n` new, `j/k` + `Enter`, `e` edit, `Ctrl/⌘K` command line (`help`, `find`, `look`, `idea`, `note`, `seal`, `go`, `roll`). Deep link: `#codex`.
- Data: `src/data/board.ts` mirrors the Project Board's `claude db` schema (`projects`, `notes`, `meta/inbox|layout|usage|schedule`). The mock store persists to localStorage; `?fresh` starts from the sample.
- Click a monitor to zoom in with a details panel (Jump in / Repo). Esc, the ×, or a click outside returns. Deep link: `#<projectId>`.
- Click the D20 to roll, the viking to bonk, the lucky cat to wave, the desk lamp to switch it, the neon sign to make it buzz.
