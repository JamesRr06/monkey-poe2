// What the character has and needs, read from an imported build: resistances (with the
// over-cap margin PoB exports), attributes against requirements, life vs energy shield,
// defence type, and what each equipped item contributes. Every value can be edited in the UI,
// so the guide also works without a build.

import type { Build, Item } from "../pob/parse";
import { ARMOUR_SLOTS, CRAFT_SLOTS, craftSlotOf, type CraftData, type CraftSlot, type DefenceTag, tiersFor, baseTags, type Family } from "./data";

export type Element = "fire" | "cold" | "lightning" | "chaos";
export const ELEMENTS: Element[] = ["fire", "cold", "lightning", "chaos"];
export type Attribute = "str" | "dex" | "int";
export const ATTRS: Attribute[] = ["str", "dex", "int"];
export type Pool = "life" | "es" | "hybrid";
export type Playstyle = "attack" | "spell" | "minion";

export interface Resist {
  /** Uncapped total (PoB's capped value + over-cap). */
  total: number;
  /** The value to reach: max resistance for elements, a chosen target for chaos. */
  target: number;
}

export interface Profile {
  level: number;
  res: Record<Element, Resist>;
  attr: Record<Attribute, { have: number; req: number }>;
  pool: Pool;
  defence: DefenceTag;
  playstyle: Playstyle;
}

/** What one item gives, for the stats the guide tracks. */
export interface Contribution {
  fire: number;
  cold: number;
  lightning: number;
  chaos: number;
  str: number;
  dex: number;
  int: number;
  life: number;
  es: number;
  mana: number;
  spirit: number;
  moveSpeed: number;
}

export const emptyContribution = (): Contribution => ({
  fire: 0, cold: 0, lightning: 0, chaos: 0, str: 0, dex: 0, int: 0, life: 0, es: 0, mana: 0, spirit: 0, moveSpeed: 0,
});

const RES_KEY: Record<string, Element> = { fire: "fire", cold: "cold", lightning: "lightning", chaos: "chaos" };
const ATTR_KEY: Record<string, Attribute> = { strength: "str", dexterity: "dex", intelligence: "int" };

/** Sums what mod lines give. Handles "all Elemental Resistances", two-element and two-attribute mods. */
export function contributionOf(lines: string[]): Contribution {
  const c = emptyContribution();
  for (const raw of lines) {
    const line = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = /^([+-]\d+)% to all Elemental Resistances$/i.exec(line))) {
      const v = Number(m[1]);
      c.fire += v;
      c.cold += v;
      c.lightning += v;
    } else if ((m = /^([+-]\d+)% to (Fire|Cold|Lightning|Chaos)(?: and (Fire|Cold|Lightning|Chaos))? Resistances?$/i.exec(line))) {
      const v = Number(m[1]);
      c[RES_KEY[m[2].toLowerCase()]] += v;
      if (m[3]) c[RES_KEY[m[3].toLowerCase()]] += v;
    } else if ((m = /^([+-]\d+) to all Attributes$/i.exec(line))) {
      const v = Number(m[1]);
      c.str += v;
      c.dex += v;
      c.int += v;
    } else if ((m = /^([+-]\d+) to (Strength|Dexterity|Intelligence)(?: and (Strength|Dexterity|Intelligence))?$/i.exec(line))) {
      const v = Number(m[1]);
      c[ATTR_KEY[m[2].toLowerCase()]] += v;
      if (m[3]) c[ATTR_KEY[m[3].toLowerCase()]] += v;
    } else if ((m = /^([+-]\d+) to maximum (Life|Energy Shield|Mana)$/i.exec(line))) {
      const key = m[2].toLowerCase() === "life" ? "life" : m[2].toLowerCase() === "mana" ? "mana" : "es";
      c[key] += Number(m[1]);
    } else if ((m = /^([+-]\d+) to Spirit$/i.exec(line))) {
      c.spirit += Number(m[1]);
    } else if ((m = /^(\d+)% increased Movement Speed$/i.exec(line))) {
      c.moveSpeed += Number(m[1]);
    }
  }
  return c;
}

export const itemContribution = (item: Item | undefined): Contribution =>
  item ? contributionOf([...item.implicits, ...item.explicits]) : emptyContribution();

/** Gear slots as PoB names them, with two rings. */
export const GEAR_SLOTS: { pobSlot: string; slot: CraftSlot }[] = CRAFT_SLOTS.flatMap((slot): { pobSlot: string; slot: CraftSlot }[] =>
  slot === "Ring" ? [{ pobSlot: "Ring 1", slot }, { pobSlot: "Ring 2", slot }] : [{ pobSlot: slot, slot }],
);

export interface EquippedItem {
  pobSlot: string;
  slot: CraftSlot;
  item: Item;
  contribution: Contribution;
}

/** Equipped items in the slots the guide covers, from the active item set. */
export function equippedItems(build: Build): EquippedItem[] {
  const set = build.itemSets.find((s) => s.id === build.activeItemSetId) ?? build.itemSets[0];
  if (!set) return [];
  const out: EquippedItem[] = [];
  for (const { slot: pobSlot, itemId } of set.slots) {
    const slot = craftSlotOf(pobSlot);
    const item = build.items[itemId];
    if (slot && item) out.push({ pobSlot, slot, item, contribution: itemContribution(item) });
  }
  return out;
}

/** Defence type of an armour base, looked up by name in the crafting data. */
export function defenceOfBase(data: CraftData, slot: CraftSlot, baseName: string): DefenceTag | null {
  const b = data.bases[slot]?.find((x) => x.name === baseName);
  const tag = b?.tag;
  return tag && tag !== "str_dex_int_armour" ? (tag as DefenceTag) : null;
}

function guessDefence(data: CraftData, build: Build, items: EquippedItem[]): DefenceTag {
  const votes = new Map<DefenceTag, number>();
  for (const e of items) {
    if (!ARMOUR_SLOTS.includes(e.slot)) continue;
    const tag = defenceOfBase(data, e.slot, e.item.base);
    if (tag) votes.set(tag, (votes.get(tag) ?? 0) + (e.slot === "Body Armour" ? 2 : 1));
  }
  const voted = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
  if (voted) return voted[0];
  const s = build.stats;
  const armour = s.Armour ?? 0;
  const evasion = s.Evasion ?? 0;
  const es = (s.EnergyShield ?? 0) * 5; // ES numbers are much smaller than armour/evasion
  const ranked = (
    [["str", armour], ["dex", evasion], ["int", es]] as [string, number][]
  ).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0) return "str_armour";
  const [first, second] = ranked;
  if (second[1] > first[1] * 0.6) {
    const pair = [first[0], second[0]].sort((a, b) => ["str", "dex", "int"].indexOf(a) - ["str", "dex", "int"].indexOf(b));
    return `${pair[0]}_${pair[1]}_armour` as DefenceTag;
  }
  return `${first[0]}_armour` as DefenceTag;
}

const SPELL_WEAPON = /Wand|Staff|Sceptre|Focus/i;
const MINION_SKILL = /Skeleton|Zombie|Spectre|Golem|Raise|Minion|Companion|Bind Spectre|Wolf|Arsonist|Reaver|Storm Mage|Frost Mage|Sniper/i;

function guessPlaystyle(build: Build, mainSkill: string | undefined): Playstyle {
  if (mainSkill && MINION_SKILL.test(mainSkill)) return "minion";
  const set = build.itemSets.find((s) => s.id === build.activeItemSetId) ?? build.itemSets[0];
  const weaponId = set?.slots.find((s) => s.slot === "Weapon 1")?.itemId;
  const weapon = weaponId ? build.items[weaponId] : undefined;
  return !weapon || SPELL_WEAPON.test(weapon.base) ? "spell" : "attack";
}

export const DEFAULT_RES_CAP = 75;

/** Reads the profile from PoB's exported stats. */
export function profileFromBuild(data: CraftData, build: Build, mainSkill?: string): Profile {
  const s = build.stats;
  const items = equippedItems(build);
  const res = {} as Record<Element, Resist>;
  for (const el of ELEMENTS) {
    const key = `${el[0].toUpperCase()}${el.slice(1)}Resist`;
    const value = s[key] ?? 0;
    const over = s[`${key}OverCap`] ?? 0;
    // PoB exports the capped value; when over the cap, that value is the max resistance.
    const cap = over > 0 ? value : Math.max(DEFAULT_RES_CAP, value);
    res[el] = { total: value + over, target: el === "chaos" ? Math.min(0, cap) : cap };
  }
  const attr = {} as Profile["attr"];
  for (const a of ATTRS) {
    const key = a[0].toUpperCase() + a.slice(1);
    attr[a] = { have: s[key] ?? 0, req: s[`Req${key}`] ?? 0 };
  }
  const life = s.Life ?? 0;
  const es = s.EnergyShield ?? 0;
  const pool: Pool = es > life ? "es" : es >= life * 0.4 ? "hybrid" : "life";
  return {
    level: build.level,
    res,
    attr,
    pool,
    defence: guessDefence(data, build, items),
    playstyle: guessPlaystyle(build, mainSkill),
  };
}

/** A blank profile for players without a build: caps not reached, no requirements. */
export function manualProfile(): Profile {
  return {
    level: 80,
    res: {
      fire: { total: 40, target: DEFAULT_RES_CAP },
      cold: { total: 40, target: DEFAULT_RES_CAP },
      lightning: { total: 40, target: DEFAULT_RES_CAP },
      chaos: { total: -20, target: 0 },
    },
    attr: { str: { have: 0, req: 0 }, dex: { have: 0, req: 0 }, int: { have: 0, req: 0 } },
    pool: "life",
    defence: "str_armour",
    playstyle: "attack",
  };
}

/** Missing resistance / attribute points with the current gear. */
export function deficits(p: Profile) {
  const res = {} as Record<Element, number>;
  for (const el of ELEMENTS) res[el] = Math.max(0, p.res[el].target - p.res[el].total);
  const attr = {} as Record<Attribute, number>;
  for (const a of ATTRS) attr[a] = Math.max(0, p.attr[a].req - p.attr[a].have);
  return { res, attr };
}

export interface SlotReview {
  slot: CraftSlot;
  pobSlot: string;
  item?: Item;
  /** 0 (empty or useless) to 1 (top rolls for what this character needs). */
  score: number;
  notes: string[];
}


/**
 * Rates each gear slot for this character, worst first, so the guide can suggest what to craft.
 * Uniques are listed but not rated: they are usually worn for their unique effect.
 */
export function reviewSlots(data: CraftData, p: Profile, items: EquippedItem[]): SlotReview[] {
  const reviews: SlotReview[] = [];
  for (const { slot, pobSlot } of GEAR_SLOTS) {
    const e = items.find((x) => x.pobSlot === pobSlot);
    if (!e) {
      reviews.push({ slot, pobSlot, score: 0, notes: ["Empty slot"] });
      continue;
    }
    if (e.item.rarity === "UNIQUE" || e.item.rarity === "RELIC") {
      reviews.push({ slot, pobSlot, item: e.item, score: Number.POSITIVE_INFINITY, notes: ["Unique: kept for its effect"] });
      continue;
    }
    const tags = baseTags(slot, p.defence);
    const top = (f: Family) => tiersFor(data, f, tags)[0]?.max ?? 0;
    const c = e.contribution;
    const notes: string[] = [];
    let score = 0;
    let parts = 0;

    // Life / energy shield prefix.
    if (p.pool !== "es") {
      const best = top("life");
      if (best) {
        parts++;
        score += Math.min(1, c.life / best);
        if (c.life === 0) notes.push("No life");
        else if (c.life < best * 0.6) notes.push(`Low life (+${c.life}, best roll +${best})`);
      }
    }
    if (p.pool !== "life") {
      parts++;
      const hasEs = c.es > 0 || e.item.explicits.some((l) => /Energy Shield/i.test(l));
      score += hasEs ? 1 : 0;
      if (!hasEs) notes.push("No energy shield");
    }
    // Resistances: up to two resistance suffixes count as a well-rolled item.
    const resTotal = c.fire + c.cold + c.lightning + Math.max(0, c.chaos);
    const resBest = top("fireRes") * 2 || top("allRes") * 3;
    if (resBest) {
      parts++;
      score += Math.min(1, resTotal / resBest);
      if (resTotal === 0) notes.push("No resistances");
      else if (resTotal < resBest * 0.4) notes.push(`Low resistances (${resTotal}% total)`);
    }
    if (slot === "Boots") {
      parts++;
      const best = top("moveSpeed");
      score += best ? Math.min(1, c.moveSpeed / best) : 0;
      if (c.moveSpeed === 0) notes.push("No movement speed");
      else if (c.moveSpeed < best - 10) notes.push(`Movement speed ${c.moveSpeed}% (best ${best}%)`);
    }
    if (e.item.rarity === "MAGIC" || e.item.rarity === "NORMAL") notes.push(`${e.item.rarity === "MAGIC" ? "Magic" : "Normal"} item: room for more mods`);
    reviews.push({ slot, pobSlot, item: e.item, score: parts ? score / parts : 0, notes });
  }
  return reviews.sort((a, b) => a.score - b.score);
}

