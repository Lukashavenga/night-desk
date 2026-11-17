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

In dev, `window.__mock.set('tidepool', { attention: 'you', nextAction: '…' })` flips a screen live.

## Interaction

- Click the **Starfall Tactics** monitor to open the **Codex**: a full-screen CRT UI in that screen's style with every project (quest log, Enter/Archives links), clocks for Amsterdam/New York/California/Sydney, today/tomorrow weather, and the Amsterdam schedule (`src/data/schedule.ts`, sample data until a calendar is connected). Deep link: `#codex`.
- Click a monitor to zoom in with a details panel (Jump in / Repo). Esc, the ×, or a click outside returns. Deep link: `#<projectId>`.
- Click the D20 to roll, the viking to bonk, the lucky cat to wave, the desk lamp to switch it, the neon sign to make it buzz.
