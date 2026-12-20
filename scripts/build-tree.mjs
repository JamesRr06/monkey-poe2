#!/usr/bin/env node
// Builds a slim copy of GGG's official PoE2 passive tree export for the website.
//
// Source: https://github.com/grindinggear/poe2-skilltree-export (data published by
// Grinding Gear Games for tool developers). We keep only what the viewer needs
// (positions, names, stats, links) so the file stays small enough for mobile.
//
// Usage:
//   node scripts/build-tree.mjs                 # downloads data.json at the pinned ref
//   node scripts/build-tree.mjs path/to/data.json [label]
//
// Output: public/data/tree.json

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/tree.json");

// Bump these when GGG publishes a new export.
const PINNED_REF = "73854d1";
const PINNED_LABEL = "1.0.0 preview";

async function loadSource(arg) {
  if (arg) return JSON.parse(await readFile(arg, "utf8"));
  const url = `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${PINNED_REF}/data.json`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  return res.json();
}

const round = (n) => Math.round(n);

// Node kinds, kept in sync with src/lib/tree/types.ts
const KIND = { normal: 0, notable: 1, keystone: 2, jewel: 3, classStart: 4, ascStart: 5, attribute: 6 };

function kindOf(n) {
  if (n.classStartIndex) return KIND.classStart;
  if (n.isAscendancyStart) return KIND.ascStart;
  if (n.isKeystone) return KIND.keystone;
  if (n.isJewelSocket) return KIND.jewel;
  if (n.isNotable) return KIND.notable;
  if (n.isGenericAttribute) return KIND.attribute;
  return KIND.normal;
}

const cleanStat = (s) =>
  s
    // "[Hit|Hits]" -> "Hits", "[Strength]" -> "Strength"
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1")
    .replace(/<[^>]+>\{([^}]*)\}/g, "$1");

async function main() {
  const [, , srcPath, label] = process.argv;
  const src = await loadSource(srcPath);

  const classes = src.classes.map((c, index) => ({
    name: c.name,
    index,
    ascendancies: c.ascendancies
      .filter((a) => a.name)
      .map((a) => ({ id: a.id, name: a.name })),
  }));

  const nodes = {};
  for (const [id, n] of Object.entries(src.nodes)) {
    if (n.x === undefined || n.isMastery) continue;
    const out = {
      x: round(n.x),
      y: round(n.y),
      k: kindOf(n),
      n: n.name,
    };
    if (n.stats?.length) out.s = n.stats.map(cleanStat);
    if (n.ascendancyId) out.a = n.ascendancyId;
    if (n.classStartIndex) out.c = n.classStartIndex;
    nodes[id] = out;
  }

  // Arc information: connections[] gives the centre of the orbit the link follows.
  const arcs = new Map();
  for (const [id, n] of Object.entries(src.nodes)) {
    for (const c of n.connections ?? []) {
      if (c.orbit && c.orbitX !== undefined) {
        const key = [id, c.to].sort().join("-");
        arcs.set(key, [round(c.orbitX), round(c.orbitY)]);
      }
    }
  }

  const seen = new Set();
  const edges = [];
  for (const [id, n] of Object.entries(src.nodes)) {
    for (const to of n.out ?? []) {
      const a = nodes[id];
      const b = nodes[to];
      if (!a || !b) continue;
      // Do not draw the link between a class start and its ascendancy area.
      if (Boolean(a.a) !== Boolean(b.a)) continue;
      if (src.nodes[id].hideConnection || src.nodes[to].hideConnection) continue;
      const key = [id, to].sort().join("-");
      if (seen.has(key)) continue;
      seen.add(key);
      const arc = arcs.get(key);
      edges.push(arc ? [Number(id), Number(to), arc[0], arc[1]] : [Number(id), Number(to)]);
    }
  }

  const tree = {
    source: "grindinggear/poe2-skilltree-export",
    version: label ?? PINNED_LABEL,
    bounds: { minX: src.min_x, minY: src.min_y, maxX: src.max_x, maxY: src.max_y },
    classes,
    nodes,
    edges,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(tree));
  console.log(
    `Wrote ${OUT}: ${Object.keys(nodes).length} nodes, ${edges.length} edges, ${(JSON.stringify(tree).length / 1024).toFixed(0)} KiB`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
