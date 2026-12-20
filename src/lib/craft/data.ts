// Crafting data (public/data/craft.json), built by scripts/build-craft-data.mjs from
// Path of Building PoE2's data files: mod tiers with the item level they need, base types
// and what each essence guarantees.

export type Family =
  | "life" | "es" | "esPct" | "armour" | "armourPct" | "evasion" | "evasionPct"
  | "armourEvasionPct" | "armourEsPct" | "evasionEsPct"
  | "fireRes" | "coldRes" | "lightningRes" | "chaosRes" | "allRes"
  | "str" | "dex" | "int" | "allAttr" | "moveSpeed" | "mana" | "spirit" | "rarity"
  | "attackSpeed" | "castSpeed" | "lifeRegen";

export interface CraftMod {
  id: string;
  family: Family;
  /** P = prefix, S = suffix */
  type: "P" | "S";
  affix: string;
  text: string;
  /** Minimum item level for this tier. */
  level: number;
  group: string;
  /** [tag, weight] in PoB order: the first tag the base has decides if the mod can roll. */
  weights: [string, number][];
}

export interface CraftBase {
  name: string;
  subType: string;
  /** Defence type tag for armour pieces (str_armour, dex_int_armour…), null for jewellery. */
  tag: string | null;
  level: number;
  str: number;
  dex: number;
  int: number;
  armour: number;
  evasion: number;
  es: number;
  implicit?: string;
}

export interface EssenceMod {
  modId: string;
  family: Family | "anyAttr" | "defencePct" | null;
  text: string;
  level: number;
}

export interface Essence {
  name: string;
  type: string;
  tierLevel: number;
  perSlot: Partial<Record<CraftSlot, EssenceMod>>;
}

export interface CraftData {
  version: string;
  source: string;
  mods: CraftMod[];
  bases: Record<CraftSlot, CraftBase[]>;
  essences: Essence[];
}

export const CRAFT_SLOTS = ["Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring", "Belt"] as const;
export type CraftSlot = (typeof CRAFT_SLOTS)[number];
export const ARMOUR_SLOTS: readonly CraftSlot[] = ["Helmet", "Body Armour", "Gloves", "Boots"];

/** Maps PoB slot names ("Ring 2") to the guide's slots. */
export function craftSlotOf(pobSlot: string): CraftSlot | null {
  if (pobSlot.startsWith("Ring")) return "Ring";
  return (CRAFT_SLOTS as readonly string[]).includes(pobSlot) ? (pobSlot as CraftSlot) : null;
}

export const DEFENCE_TYPES = [
  { tag: "str_armour", label: "Armour (Str)" },
  { tag: "dex_armour", label: "Evasion (Dex)" },
  { tag: "int_armour", label: "Energy shield (Int)" },
  { tag: "str_dex_armour", label: "Armour / Evasion" },
  { tag: "str_int_armour", label: "Armour / Energy shield" },
  { tag: "dex_int_armour", label: "Evasion / Energy shield" },
] as const;
export type DefenceTag = (typeof DEFENCE_TYPES)[number]["tag"];

const SLOT_TAG: Record<CraftSlot, string> = {
  Helmet: "helmet",
  "Body Armour": "body_armour",
  Gloves: "gloves",
  Boots: "boots",
  Amulet: "amulet",
  Ring: "ring",
  Belt: "belt",
};

/** Tags a base of this slot and defence type has, as the game uses them for mod rolls. */
export function baseTags(slot: CraftSlot, defence: DefenceTag | null): string[] {
  const tags = [SLOT_TAG[slot], "default"];
  if (ARMOUR_SLOTS.includes(slot)) {
    tags.push("armour");
    if (defence) tags.push(defence);
  }
  return tags;
}

/** PoB's rule: the first weight key the base has decides the spawn weight. */
export function canRoll(mod: CraftMod, tags: string[]): boolean {
  const hit = mod.weights.find(([k]) => tags.includes(k));
  return !!hit && hit[1] > 0;
}

export interface Tier {
  /** 1 = best. */
  tier: number;
  mod: CraftMod;
  min: number;
  max: number;
}

/** First number range in a mod text: "+(41-45)% to Fire Resistance" → [41, 45]; "35% increased…" → [35, 35]. */
export function rangeOf(text: string): [number, number] {
  const r = /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/.exec(text);
  if (r) return [Number(r[1]), Number(r[2])];
  const n = /(\d+(?:\.\d+)?)/.exec(text);
  return n ? [Number(n[1]), Number(n[1])] : [0, 0];
}

/** All tiers of a mod family that can roll on this base, best first. */
export function tiersFor(data: CraftData, family: Family, tags: string[]): Tier[] {
  const mods = data.mods.filter((m) => m.family === family && canRoll(m, tags));
  // A family can have a local and a global group (e.g. flat armour on a belt vs on gloves);
  // only one applies to a given base, but keep the one with the most tiers if both do.
  const byGroup = new Map<string, CraftMod[]>();
  for (const m of mods) byGroup.set(m.group, [...(byGroup.get(m.group) ?? []), m]);
  const best = [...byGroup.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  return [...best]
    .sort((a, b) => b.level - a.level)
    .map((mod, i) => {
      const [min, max] = rangeOf(mod.text);
      return { tier: i + 1, mod, min, max };
    });
}

let cache: Promise<CraftData> | null = null;

export function loadCraftData(): Promise<CraftData> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/craft.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not load the crafting data (HTTP ${r.status})`);
    return r.json() as Promise<CraftData>;
  });
  return cache;
}
