<div align="center">

# NIGHT//DESK

**ナイト・デスク**

A wall of old CRTs over a canal city, running a project board you can actually use.

[**Enter the room**](https://lukashavenga.github.io/night-desk/?enter) &nbsp;·&nbsp; [**OS only**](https://lukashavenga.github.io/night-desk/board.html) &nbsp;·&nbsp; [Title screen](https://lukashavenga.github.io/night-desk/?title)

<img src="docs/media/sunset.webp" alt="Three hours of sunset at the desk, sped up" width="100%">

</div>

The sun really sets in that window: it follows the real sky over Amsterdam, and the lights across the canal come on as it goes. Every screen is live. Click the big tube and you are inside a 90s operating system that happens to be a full project board.

Everything is built in code with [three.js](https://threejs.org). There are no 3D models: the CRTs, the Viking, the knitted throw, the ivy and the city are all geometry and canvas textures generated at load.

## Two ways in

| | The room | OS only |
| --- | --- | --- |
| **What** | The whole desk in 3D | Just the project board, full screen |
| **Open** | [`/?enter`](https://lukashavenga.github.io/night-desk/?enter) | [`/board.html`](https://lukashavenga.github.io/night-desk/board.html) |
| **Wants** | A desktop GPU, and up to a minute to compile a couple of hundred shaders | Anything with a browser, phones included |
| **Loads three.js** | Yes | No, about 1.2 MB in all |

The title screen asks which one you want and can remember it. You can switch at any time: the **OS ONLY** chip in the corner of the room, the **ROOM** button in the OS, or the commands `os` and `room`. If the room can't keep up on your machine, it offers the OS by itself.

## The OS

<img src="docs/media/os.webp" alt="Booting the OS, inspecting a quest and using the command line" width="100%">

<table>
<tr>
<td width="72%" valign="top"><img src="docs/media/os-desktop.webp" alt="The quest log on a desktop screen"></td>
<td width="28%" valign="top"><img src="docs/media/os-phone.webp" alt="The quest log on a phone"></td>
</tr>
</table>

- **Quests** are projects: grouped by area, dragged to reorder, filtered by who they are waiting on. Each one opens with where you stopped, what it needs next, and its issues, commits and pull requests.
- **Scrolls** are notes, one of which comes back each day as the omen. **Inventory** is an inbox you can promote to a quest. **Vault** is the archive. **Mana** is a usage meter.
- **Command line** with history and tab completion: `look`, `find`, `new`, `idea`, `note`, `seal`, `go`, `roll`. Press `Ctrl K`, or type `help`.
- **On a phone** it becomes a task board with a tab bar, swipes and full-screen sheets, and installs to the home screen.

The public site runs on a **made-up demo board**. Edit it freely: changes stay in your browser, and *System → Reset demo* puts it back.

## The room

<img src="docs/media/tour.webp" alt="A flight past the desk" width="100%">

| Clear night | Rain |
| --- | --- |
| ![The desk at night under a full moon](docs/media/night.webp) | ![The desk on a rainy evening](docs/media/rain.webp) |

| | | |
| --- | --- | --- |
| ![Viking bobblehead](docs/media/close-viking.webp) | ![Field oscilloscope](docs/media/close-scope.webp) | ![The CRT stack](docs/media/close-stack.webp) |
| ![The wall](docs/media/close-wall.webp) | ![Notebook, mug and goblin](docs/media/close-notes.webp) | ![The shelves](docs/media/close-shelf.webp) |

**Things to poke:** bonk the Viking, roll the D20, switch the lamp, buzz the neon, make the cat wave, write on the sticky notes, and change channel on the late show.

Tall screens get their own composition:

<p align="center"><img src="docs/media/portrait.webp" alt="Portrait composition" width="420"></p>

### Try a different sky

| Link | What you get |
| --- | --- |
| [`?time=21:30`](https://lukashavenga.github.io/night-desk/?time=21:30) | Night |
| [`?time=16:08&speed=600`](https://lukashavenga.github.io/night-desk/?time=16:08&speed=600) | A sunset time-lapse |
| [`?weather=rain&time=20:30`](https://lukashavenga.github.io/night-desk/?weather=rain&time=20:30) | A wet evening |
| [`?quality=low`](https://lukashavenga.github.io/night-desk/?quality=low) | The phone tier |
| [`?stats`](https://lukashavenga.github.io/night-desk/?stats) | A frame counter |

## How it works

- **Tubes** (`src/screens`): each screen is a canvas run through a CRT shader with barrel curve, beam scanlines that widen with brightness, an aperture grille, halation, convergence error and a rolling hum bar.
- **Hardware** (`src/scene`): five CRT models with seeded wear, sticker-bombing from one shared atlas, blinking lamps, VU needles, antennas, and the steel rack that holds them up.
- **Outside** (`src/world`, `src/time`): sun and moon positions, sky colours, procedural canal houses, and a river with planar reflections. Weather comes from [Open-Meteo](https://open-meteo.com).
- **Light** (`src/render`): ambient occlusion, depth of field, god rays, bloom and a split-tone grade, with image-based light captured from the room itself.
- **Speed**: shadow maps redraw only when something moved, static meshes are merged per material, smoke reads one baked noise texture, and the render scale follows the device.

## Run it

```
npm install
npm run dev        # http://localhost:5173, or /board.html for the OS
npm run build      # typecheck and production build into ./dist
```

The OS has two Playwright suites, `node scripts/board-os-test.mjs` and `npm run test:mobile`. Run `npx playwright install chromium` first. `scripts/showcase.mjs` captures everything on this page.

## Your own data

Nothing personal ships from here. A clone and the public build only know the fictional board in `src/data/demo.ts`. To run the desk on your own board, write a store with the `BoardStore` interface (`src/data/board.ts`) in `src/data/bridgeStore.ts`, plus an optional Vite plugin in `scripts/boardBridge.mjs`. Both are git-ignored, loaded only by the dev server, and never part of a build. Artwork in `assets/local/` overrides the public pictures the same way.
