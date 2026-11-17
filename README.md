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
- `src/render/` — hero camera with slow drift, post chain (bloom → ACES → vignette), quality tiers.

## Dev URL params

| param | effect |
| --- | --- |
| `?still` | no camera drift, no simulated commits (for screenshots) |
| `?cam=<projectId>` | frame one screen up close |
| `?mock=many` | 10 live + 2 archived projects (overflow + archive shelves) |
| `?quality=low` | force the mobile tier |
| `?stats` | fps counter |

In dev, `window.__mock.set('tidepool', { attention: 'you', nextAction: '…' })` flips a screen live.
