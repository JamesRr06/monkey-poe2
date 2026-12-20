#!/usr/bin/env node
// Builds public/data/craft.json for the crafting guide from Path of Building PoE2's data
// files (generated from the game files by the PoB team): item mods with tiers and the item
// levels they need, base types, and what each essence guarantees.
//
// We only keep the mod families the guide reasons about (life, ES, defences, resistances,
// attributes, a few speed/utility mods), for armour pieces and jewellery.
// Spawn weights are not used: the guide gives rules, not probabilities.
//
// Usage:
//   node scripts/build-craft-data.mjs            # downloads the files at the pinned commit
//   node scripts/build-craft-data.mjs <dir>      # reads ModItem.lua, Essence.lua, Bases/*.lua from <dir>

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/craft.json");

// Bump when PathOfBuilding-PoE2 updates its data for a new patch.
const PINNED_COMMIT = "fe64d19f40608af7595d4a737441c7651aa33e2f";
const PINNED_LABEL = "PoE2 1.0 (PoB2 data fe64d19)";

const FILES = {
  mods: "src/Data/ModItem.lua",
  exclusive: "src/Data/ModItemExclusive.lua",
  essences: "src/Data/Essence.lua",
  gloves: "src/Data/Bases/gloves.lua",
  helmet: "src/Data/Bases/helmet.lua",
  body: "src/Data/Bases/body.lua",
  boots: "src/Data/Bases/boots.lua",
  amulet: "src/Data/Bases/amulet.lua",
  ring: "src/Data/Bases/ring.lua",
  belt: "src/Data/Bases/belt.lua",
};

async function load(key, dir) {
  if (dir) {
    const local = key === "mods" ? "ModItem.lua" : key === "exclusive" ? "ModItemExclusive.lua" : key === "essences" ? "Essence.lua" : `Bases_${key}.lua`;
    return readFile(join(dir, local), "utf8");
  }
  const url = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/${PINNED_COMMIT}/${FILES[key]}`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} for ${url}`);
  return res.text();
}

const strings = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);

/** One mod per line: ["Id"] = { type = "Prefix", affix = "…", "text", …, level = N, group = "…", weightKey = {…}, weightVal = {…}, … } */
function parseMods(lua) {
  const mods = {};
  for (const line of lua.split("\n")) {
    const m = /^\s*\["([^"]+)"\] = \{ (?:type = "(\w+)", )?affix = "([^"]*)", (.*?)statOrder = .*?level = (\d+), group = "([^"]+)", weightKey = \{([^}]*)\}, weightVal = \{([^}]*)\}/.exec(line);
    if (!m) continue;
    const [, id, type, affix, texts, level, group, wk, wv] = m;
    mods[id] = {
      id,
      type: type ?? "",
      affix,
      lines: strings(texts),
      level: Number(level),
      group,
      weightKey: strings(wk),
      weightVal: (wv.match(/\d+/g) ?? []).map(Number),
    };
  }
  return mods;
}

// Mod families the guide knows. Single-line mods only (hybrids are skipped).
const FAMILIES = [
  ["life", /^\+\S+ to maximum Life$/],
  ["es", /^\+\S+ to maximum Energy Shield$/],
  ["esPct", /^\S+% increased Energy Shield$/],
  ["armour", /^\+\S+ to Armour$/],
  ["armourPct", /^\S+% increased Armour$/],
  ["evasion", /^\+\S+ to Evasion Rating$/],
  ["evasionPct", /^\S+% increased Evasion Rating$/],
  ["armourEvasionPct", /^\S+% increased Armour and Evasion$/],
  ["armourEsPct", /^\S+% increased Armour and Energy Shield$/],
  ["evasionEsPct", /^\S+% increased Evasion and Energy Shield$/],
  ["fireRes", /^\+\S+% to Fire Resistance$/],
  ["coldRes", /^\+\S+% to Cold Resistance$/],
  ["lightningRes", /^\+\S+% to Lightning Resistance$/],
  ["chaosRes", /^\+\S+% to Chaos Resistance$/],
  ["allRes", /^\+\S+% to all Elemental Resistances$/],
  ["str", /^\+\S+ to Strength$/],
  ["dex", /^\+\S+ to Dexterity$/],
  ["int", /^\+\S+ to Intelligence$/],
  ["allAttr", /^\+\S+ to all Attributes$/],
  ["moveSpeed", /^\S+% increased Movement Speed$/],
  ["mana", /^\+\S+ to maximum Mana$/],
  ["spirit", /^\+\S+ to Spirit$/],
  ["rarity", /^\S+% increased Rarity of Items found$/],
  ["attackSpeed", /^\S+% increased Attack Speed$/],
  ["castSpeed", /^\S+% increased Cast Speed$/],
  ["lifeRegen", /^\S+ Life Regeneration per second$/],
];
const familyOf = (mod) => {
  if (mod.lines.length !== 1) return null;
  for (const [key, re] of FAMILIES) if (re.test(mod.lines[0])) return key;
  return null;
};

const SLOT_TAGS = ["helmet", "body_armour", "gloves", "boots", "amulet", "ring", "belt"];
const ARMOUR_TAGS = ["str_armour", "dex_armour", "int_armour", "str_dex_armour", "str_int_armour", "dex_int_armour", "str_dex_int_armour"];
const RELEVANT_TAGS = new Set([...SLOT_TAGS, ...ARMOUR_TAGS, "armour", "default"]);

function parseBases(lua) {
  const out = [];
  for (const block of lua.split(/^itemBases\[/m).slice(1)) {
    const get = (k) => new RegExp(`\\b${k} = "((?:[^"\\\\]|\\\\.)*)"`).exec(block)?.[1];
    const tags = [...(/tags = \{([^}]*)\}/.exec(block)?.[1] ?? "").matchAll(/(\w+) = true/g)].map((m) => m[1]);
    const req = /req = \{([^}]*)\}/.exec(block)?.[1] ?? "";
    const reqNum = (k) => Number(new RegExp(`\\b${k} = (\\d+)`).exec(req)?.[1] ?? 0);
    const armour = /armour = \{([^}]*)\}/.exec(block)?.[1] ?? "";
    const def = (k) => Number(new RegExp(`\\b${k} = (\\d+)`).exec(armour)?.[1] ?? 0);
    const implicit = get("implicit")?.replace(/\\n/g, "\n");
    out.push({
      name: get("name"),
      subType: get("subType") ?? "",
      tags,
      level: reqNum("level") || 1,
      str: reqNum("str"),
      dex: reqNum("dex"),
      int: reqNum("int"),
      armour: def("Armour"),
      evasion: def("Evasion"),
      es: def("EnergyShield"),
      implicit,
    });
  }
  return out;
}

const ESSENCE_FAMILY = { Attribute: "anyAttr", Defences: "defencePct" };

// Bases the guide never recommends: special/unique-only bases and ones that change affix counts.
const skipBase = (b) =>
  b.tags.some((t) => ["not_for_sale", "demigods", "runeforged"].includes(t)) ||
  /Modifiers? allowed|Grants Skill|as though|Runic Ward|\{unscalable\}/.test(b.implicit ?? "");
const ARMOUR_SLOTS = new Set(["Helmet", "Body Armour", "Gloves", "Boots"]);

async function main() {
  const dir = process.argv[2];
  const [modsLua, exclusiveLua, essLua] = await Promise.all([load("mods", dir), load("exclusive", dir), load("essences", dir)]);
  const allMods = parseMods(modsLua);
  const exclusive = parseMods(exclusiveLua);

  const mods = [];
  for (const mod of Object.values(allMods)) {
    if (mod.type !== "Prefix" && mod.type !== "Suffix") continue;
    const family = familyOf(mod);
    if (!family) continue;
    // Keep only the weight keys that matter for armour pieces and jewellery.
    const weights = [];
    mod.weightKey.forEach((k, i) => {
      if (RELEVANT_TAGS.has(k)) weights.push([k, mod.weightVal[i] ?? 0]);
    });
    if (!weights.some(([k, w]) => w > 0 && k !== "default")) continue;
    mods.push({ id: mod.id, family, type: mod.type === "Prefix" ? "P" : "S", affix: mod.affix, text: mod.lines[0], level: mod.level, group: mod.group, weights });
  }
  mods.sort((a, b) => a.family.localeCompare(b.family) || a.group.localeCompare(b.group) || a.level - b.level);

  const bases = {};
  const slotFiles = { Helmet: "helmet", "Body Armour": "body", Gloves: "gloves", Boots: "boots", Amulet: "amulet", Ring: "ring", Belt: "belt" };
  for (const [slot, key] of Object.entries(slotFiles)) {
    const list = parseBases(await load(key, dir)).filter((b) => !skipBase(b));
    bases[slot] = list
      .map(({ tags, ...b }) => ({ ...b, tag: tags.find((t) => ARMOUR_TAGS.includes(t)) ?? null }))
      // Armour pieces without a defence type are special (unique-only) bases.
      .filter((b) => !ARMOUR_SLOTS.has(slot) || b.tag);
  }

  // Essences: what each one guarantees on the slots we cover.
  const essences = [];
  for (const line of essLua.split("\n")) {
    const m = /name = "([^"]+)", type = "(\w+)", tierLevel = (\d+), mods = \{(.*)\}, \},/.exec(line);
    if (!m) continue;
    const [, name, type, tierLevel, body] = m;
    const perSlot = {};
    for (const [, slot, modId] of body.matchAll(/\["([^"]+)"\] = "([^"]+)"/g)) {
      if (!slotFiles[slot]) continue;
      const mod = allMods[modId] ?? exclusive[modId];
      if (!mod) continue;
      // Essence-only mods ("+N to Strength, Dexterity or Intelligence") get a family from the essence type.
      const family = familyOf(mod) ?? ESSENCE_FAMILY[type] ?? null;
      perSlot[slot] = { modId, family, text: mod.lines.join(" / "), level: mod.level };
    }
    if (Object.keys(perSlot).length) essences.push({ name, type, tierLevel: Number(tierLevel), perSlot });
  }

  const out = { version: PINNED_LABEL, source: `PathOfBuilding-PoE2@${PINNED_COMMIT.slice(0, 7)}`, mods, bases, essences };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out));
  console.log(`Wrote ${OUT}: ${mods.length} mods, ${Object.values(bases).flat().length} bases, ${essences.length} essences`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
