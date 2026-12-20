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

Second module: **crafting guide**, adapted to the imported character (or to numbers typed by
hand, for players without Path of Building):

- reads resistances (with PoB's over-cap margin), attribute requirements, life vs energy shield,
  defence type and attack/spell/minion from the build, all editable
- ranks gear slots from weakest to best for this character
- for the chosen slot: best base (and the best one wearable at the current level), prefixes and
  suffixes to aim for with T1-T3 and item levels, the lowest tier that is enough, what the
  replaced item's resistances/attributes mean for the new one, and what does not fit (leftovers)
- step-by-step method with PoE2 currency (essences, Exalted/Chaos/Annulment and their omens,
  Fracturing), and trade filters to buy it instead

It gives rules, not odds: mod weights are not in the game files.

Third module: **price check** (`#price`).

- PC: copy an item in game (Ctrl+C or Ctrl+Alt+C) and paste it; pasting the same item several
  times is fine (duplicates are ignored). Mods show their origin (desecrated, crafted, rune…) and tier.
- PS5: describe the item in a guided form (rarity, base type, mods picked from suggestions).
- Search by name for currency, gems, runes and uniques.
- Currency, stackables and uniques get a reference price from poe.ninja. Rares get a prefilled
  search on the official trade site, with the item's best mods at 90 % of their value.

## Stack

- Vite + React + TypeScript, static site
- Cloudflare Pages (free plan) for hosting, with one Pages Function, `functions/api/build.ts`,
  that downloads the raw code behind a share link (those sites don't allow cross-origin
  requests from browsers). It only reaches the hosts listed in `src/lib/pob/links.ts`.
- Two more Pages Functions, cached at Cloudflare's edge:
  - `functions/api/prices.ts`: reference prices from poe.ninja (cached 30 min; poe.ninja asks
    that requests come from a backend, not from each visitor).
  - `functions/api/stats.ts`: the trade site's list of stats (cached a day), used to match mods
    to trade filters. If pathofexile.com refuses it, the site falls back to
    `public/data/trade-stats.json`, saved with `npm run stats:update` from your own computer.
- The site never calls the trade search API itself: it opens pathofexile.com/trade2 with the
  search prefilled, so no shared rate limit can be exhausted.
- Vitest for tests

## Develop

```sh
npm install
npm run dev        # http://localhost:5173, the /api routes work in dev too
npm test
npm run build
```

### Passive tree data

`public/data/tree.json` is a slim copy of GGG's official export
([grindinggear/poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export)).
When GGG publishes a new tree, update `PINNED_REF` / `PINNED_LABEL` in `scripts/build-tree.mjs`
and run `npm run tree:update`.

### Crafting data

`public/data/craft.json` is built from Path of Building PoE2's data files (mods with tiers and
item levels, base types, essences). When PoB updates its data for a new patch, update
`PINNED_COMMIT` / `PINNED_LABEL` in `scripts/build-craft-data.mjs` and run `npm run craft:update`.

## Deploy (Cloudflare Pages)

Create a Pages project from this repository with build command `npm run build` and output
directory `dist`. The `functions/` folder is picked up automatically.

## Rules we follow

This site follows Grinding Gear Games' third-party tool policy: it is free (no ads, no
payments), reads nothing from the game client, and states that it is not affiliated with GGG.

Path of Exile is a trademark of Grinding Gear Games. This project is not affiliated with or
endorsed by Grinding Gear Games.
