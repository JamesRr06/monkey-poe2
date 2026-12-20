# Monkey PoE2

Free, fan-made helper website for Path of Exile 2 players, usable on phone and desktop
(PC and PS5 players alike). English only.

First module: **build viewer**. Paste a Path of Building (PoE2) code, or a link from
pobb.in, pob.codes, poe.ninja or poe2db.tw, and see:

- class, ascendancy, level, main skill and the stats PoB calculated (DPS, life, resistances…)
- the passive tree with allocated nodes (pan, pinch-zoom, tap a node for its stats), weapon-set
  points, the ascendancy, and lists of keystones and notables
- skills and support gems, gear with mods, build notes

Links are kept in the address bar (`?build=<link>`), so a page can be shared as is.

Planned next: crafting guide, item pricing.

## Stack

- Vite + React + TypeScript, static site
- Cloudflare Pages (free plan) for hosting, with one Pages Function, `functions/api/build.ts`,
  that downloads the raw code behind a share link (those sites don't allow cross-origin
  requests from browsers). It only reaches the hosts listed in `src/lib/pob/links.ts`.
- Vitest for tests

## Develop

```sh
npm install
npm run dev        # http://localhost:5173, /api/build works in dev too
npm test
npm run build
```

### Passive tree data

`public/data/tree.json` is a slim copy of GGG's official export
([grindinggear/poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export)).
When GGG publishes a new tree, update `PINNED_REF` / `PINNED_LABEL` in `scripts/build-tree.mjs`
and run `npm run tree:update`.

## Deploy (Cloudflare Pages)

Create a Pages project from this repository with build command `npm run build` and output
directory `dist`. The `functions/` folder is picked up automatically.

## Rules we follow

This site follows Grinding Gear Games' third-party tool policy: it is free (no ads, no
payments), reads nothing from the game client, and states that it is not affiliated with GGG.

Path of Exile is a trademark of Grinding Gear Games. This project is not affiliated with or
endorsed by Grinding Gear Games.
