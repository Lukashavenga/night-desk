# Night Desk

A cozy collector's desk at sundown in Three.js: one vintage CRT per project, with live screens driven by project data.

**▶ Live: [lukashavenga.github.io/night-desk](https://lukashavenga.github.io/night-desk/)** — WebGL, best on a desktop GPU. Time of day follows real Amsterdam time; try [`?time=21:30`](https://lukashavenga.github.io/night-desk/?time=21:30) for night or [`?time=16:08&speed=600`](https://lukashavenga.github.io/night-desk/?time=16:08&speed=600) for a sunset time-lapse. Click the NIGHT//DESK monitor to open the terminal.

![Night Desk at sundown](screenshots/hero-sundown.png)

| Night | Blue hour |
| --- | --- |
| ![Night](screenshots/hero-night.png) | ![Blue hour](screenshots/hero-bluehour.png) |

| Portrait | Phone |
| --- | --- |
| <img src="screenshots/hero-portrait-night.png" width="360" alt="Portrait at night"> | <img src="screenshots/hero-mobile.png" width="220" alt="Phone"> |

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
  `crtStickers.ts` sticker-bombs the sets from one shared atlas (die-cut vinyl and paper stickers, anime portraits cut from the wall art, katakana, hazard tape, peeling corners), avoiding bezels, knobs, plates and LEDs; `crtAddons.ts` adds the whip antenna, rabbit ears and the TV's backlit VU meter; `crtGreebles.ts` the used-future control hardware (button banks with blinking lamps, toggle banks under a flip guard, lamp rows, seven-segment readouts, key switches, screws); `crtRack.ts` the stencilled steel rack the top row stands on.
- `src/screens/` — per-CRT `CanvasTexture` drawing (active / needs you / waiting / idle / archived) and the CRT shader (barrel curve, scanlines, grille, pulse, HDR glow).
- `src/render/` — hero camera with slow drift, post chain (AO → bloom → ACES → vignette + grain), quality tiers, atmosphere (`haze.ts`: drifting haze sheets and the lamp's visible beam) and `katakana.ts` (stroke data shared by the neon sign and stickers, no CJK font needed).
- `src/time/` — scene clock (real Amsterdam time) and sky state from suncalc (sun/moon position, palette, city lights).
- `src/world/` — outside the window: sky dome (clouds, stars, moon phase), procedural canal houses, bridge, boats, and a river with planar reflections. The window faces west, so real sunsets happen in it.
- `src/props/` — clickable D20 and viking bobblehead, live weather cube (Open-Meteo), keyboard, mug steam, fairy lights, the magenta neon tube and the cyan ナイト neon sign hung in the window (`neonKana.ts`), the cabling and lit power strip (`cables.ts`), books, plant, dust motes.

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

- The CRT wall (`src/screens/channels.ts`, `infoScreens.ts`): **NIGHT//DESK** title screen (the fjord + longship as a game waiting for PRESS START — click to enter the terminal), **CHRONOS** (Amsterdam time, date, sunrise/sunset, NYC/CAL/SYD), **QUESTS**, **SKY** (now/today/tomorrow over a pixel Amsterdam), **LEDGER** (next events + today's reminder), **MANA** (Claude usage) and **LATE SHOW** (the reference-style artwork, cycling on channel flips with VHS static). Each tube has pixel-art behind its info and its own CRT model (monitor, TV with side controls, portable with handle, terminal, slim). Deep link `#<channelId>`.
- Portrait screens (e.g. a 2K monitor rotated) get their own taller composition automatically.
- Wall art (`assets/art`, `assets/channels`): gilded painting above the CRTs, taped poster, framed prints on the shelf, desk photo.
- Click the **NIGHT//DESK** monitor to open **NIGHT//DESK**, a 90s terminal with the Project Board's full feature set: quests grouped by area (drag to reorder or move between areas), attention filters, search, inspect drawer with GitHub issues/commits/PRs, configure drawer (all fields, colour, archive, delete), scrolls (notes + daily reminder), inbox (capture, promote, remove), vault (unarchive), Claude usage, world clocks, weather, and the Amsterdam schedule. Keyboard: `1-5` views, `/` search, `n` new, `j/k` + `Enter`, `e` edit, `Ctrl/⌘K` command line (`help`, `find`, `look`, `idea`, `note`, `seal`, `go`, `roll`). Deep link: `#codex`.
- Data: `src/data/board.ts` mirrors the Project Board's `claude db` schema (`projects`, `notes`, `meta/inbox|layout|usage|schedule`). The mock store persists to localStorage; `?fresh` starts from the sample.
- Click a monitor to zoom in with a details panel (Jump in / Repo). Esc, the ×, or a click outside returns. Deep link: `#<projectId>`.
- Click the D20 to roll, the viking to bonk, the lucky cat to wave, the desk lamp to switch it (its beam goes with it), either neon sign to make them buzz.
