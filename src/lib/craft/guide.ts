// Turns a character profile into a crafting plan for one slot: which base to use, which
// prefixes and suffixes to aim for (with T1-T3 and the tier that is enough for this
// character), the item level needed, and which currency to use, step by step.
//
// These are guide rules, not an optimiser: no probabilities or costs are computed.

import {
  ARMOUR_SLOTS, baseTags, canRoll, tiersFor,
  type CraftBase, type CraftData, type CraftSlot, type DefenceTag, type Essence, type EssenceMod, type Family, type Tier,
} from "./data";
import { ATTRS, deficits, ELEMENTS, emptyContribution, type Attribute, type Contribution, type Element, type Profile } from "./profile";

export const FAMILY_LABEL: Record<Family, string> = {
  life: "Maximum life",
  es: "Flat energy shield",
  esPct: "% increased energy shield",
  armour: "Flat armour",
  armourPct: "% increased armour",
  evasion: "Flat evasion",
  evasionPct: "% increased evasion",
  armourEvasionPct: "% increased armour and evasion",
  armourEsPct: "% increased armour and energy shield",
  evasionEsPct: "% increased evasion and energy shield",
  fireRes: "Fire resistance",
  coldRes: "Cold resistance",
  lightningRes: "Lightning resistance",
  chaosRes: "Chaos resistance",
  allRes: "All elemental resistances",
  str: "Strength",
  dex: "Dexterity",
  int: "Intelligence",
  allAttr: "All attributes",
  moveSpeed: "Movement speed",
  mana: "Maximum mana",
  spirit: "Spirit",
  rarity: "Item rarity",
  attackSpeed: "Attack speed",
  castSpeed: "Cast speed",
  lifeRegen: "Life regeneration",
};

const RES_FAMILY: Record<Element, Family> = { fire: "fireRes", cold: "coldRes", lightning: "lightningRes", chaos: "chaosRes" };
const ATTR_FAMILY: Record<Attribute, Family> = { str: "str", dex: "dex", int: "int" };
const ELEMENTAL: Element[] = ["fire", "cold", "lightning"];

export type Priority = "must" | "good" | "optional";

export interface Target {
  family: Family;
  type: "P" | "S";
  priority: Priority;
  reason: string;
  /** Value this item should give (resistances, attributes); undefined when "the more the better". */
  need?: number;
  /** Best three tiers on this base. */
  tiers: Tier[];
  /** Lowest tier whose minimum roll covers `need`. */
  enough?: Tier;
}

export interface CraftStep {
  title: string;
  detail: string;
}

export interface CraftGuide {
  slot: CraftSlot;
  defence: DefenceTag | null;
  /** Best bases: endgame first, then the best one the character can wear now if different. */
  bases: { base: CraftBase; note: string }[];
  prefixes: Target[];
  suffixes: Target[];
  /** Needs this item cannot cover (too much resistance, not enough suffixes…). */
  leftovers: string[];
  /** Item level that unlocks the "enough" tiers, and T1 of every must-have mod. */
  itemLevel: { enough: number; best: number };
  essence?: { essence: Essence; mod: EssenceMod };
  perfectEssence?: { essence: Essence; mod: EssenceMod };
  steps: CraftStep[];
  /** Search filters to buy the item instead. */
  tradeFilters: string[];
}

export interface GuideInput {
  slot: CraftSlot;
  profile: Profile;
  /** What the item being replaced gives (its resistances are lost when it is swapped out). */
  replacing?: Contribution;
}

const DEFENCE_PREFIXES: Record<DefenceTag, Family[]> = {
  str_armour: ["armourPct", "armour"],
  dex_armour: ["evasionPct", "evasion"],
  int_armour: ["esPct", "es"],
  str_dex_armour: ["armourEvasionPct", "armour"],
  str_int_armour: ["armourEsPct", "es"],
  dex_int_armour: ["evasionEsPct", "es"],
};

function pickBases(data: CraftData, slot: CraftSlot, defence: DefenceTag | null, level: number, score: (b: CraftBase) => number) {
  const list = (data.bases[slot] ?? []).filter((b) => !ARMOUR_SLOTS.includes(slot) || b.tag === defence);
  const rank = (a: CraftBase, b: CraftBase) => score(b) - score(a) || b.level - a.level || b.armour + b.evasion + b.es * 3 - (a.armour + a.evasion + a.es * 3);
  const sorted = [...list].sort(rank);
  const out: { base: CraftBase; note: string }[] = [];
  const best = sorted[0];
  if (best) out.push({ base: best, note: best.level > level ? `Endgame base (needs level ${best.level})` : "Best base for you" });
  const wearable = sorted.find((b) => b.level <= level);
  if (wearable && best && wearable !== best && best.level > level) out.push({ base: wearable, note: `Best base at your level (${level})` });
  return out;
}

/** Jewellery implicits matter: prefer one that covers a need. Armour bases are ranked by level and defences. */
function implicitScore(base: CraftBase, need: { res: Record<Element, number>; attr: Record<Attribute, number> }, profile: Profile): number {
  const imp = base.implicit ?? "";
  let s = 0;
  if (/all Elemental Resistances/.test(imp) && ELEMENTAL.filter((e) => need.res[e] > 0).length >= 2) s += 3;
  for (const el of ELEMENTS) if (need.res[el] > 0 && new RegExp(`${el} Resistance`, "i").test(imp)) s += 2;
  for (const a of ATTRS) {
    const name = { str: "Strength", dex: "Dexterity", int: "Intelligence" }[a];
    if (need.attr[a] > 0 && new RegExp(name).test(imp)) s += 2;
  }
  if (need.attr.str + need.attr.dex + need.attr.int > 0 && /all Attributes/.test(imp)) s += 2;
  if (profile.pool !== "es" && /maximum Life/.test(imp)) s += 1.5;
  if (profile.pool !== "life" && /Energy Shield/.test(imp)) s += 1.5;
  if (profile.playstyle === "minion" && /Spirit/.test(imp)) s += 1;
  if (/Charm Slot/.test(imp) && /Life Recovery from Flasks/.test(imp) && profile.pool !== "es") s += 0.5;
  return s;
}

function target(data: CraftData, tags: string[], family: Family, priority: Priority, reason: string, need?: number): Target | null {
  const all = tiersFor(data, family, tags);
  if (!all.length) return null;
  const enough = need !== undefined ? [...all].reverse().find((t) => t.min >= need) ?? all[0] : undefined;
  return { family, type: all[0].mod.type, priority, reason, need, tiers: all.slice(0, 3), enough };
}

const MAX_AFFIXES = 3;

export function buildGuide(data: CraftData, input: GuideInput): CraftGuide {
  const { slot, profile } = input;
  const replacing = input.replacing ?? emptyContribution();
  const isArmour = ARMOUR_SLOTS.includes(slot);
  const defence = isArmour ? profile.defence : null;
  const tags = baseTags(slot, defence);
  const def = deficits(profile);
  const leftovers: string[] = [];

  // What the new item must give so that, once it replaces the old one, the caps still hold.
  const resNeed = {} as Record<Element, number>;
  for (const el of ELEMENTS) resNeed[el] = Math.max(0, profile.res[el].target - (profile.res[el].total - replacing[el]));

  const attrNeedBase = {} as Record<Attribute, number>;
  for (const a of ATTRS) attrNeedBase[a] = Math.max(0, profile.attr[a].req - (profile.attr[a].have - replacing[a]));

  const bases = pickBases(data, slot, defence, profile.level, (b) => (isArmour ? 0 : implicitScore(b, { res: resNeed, attr: attrNeedBase }, profile)));
  const base = bases[0]?.base;
  // The new base's own requirement can be higher than what the build needs today.
  const attrNeed = { ...attrNeedBase };
  if (base) {
    for (const a of ATTRS) attrNeed[a] = Math.max(attrNeed[a], base[a] - (profile.attr[a].have - replacing[a]));
  }
  // The chosen jewellery implicit already covers part of the need.
  if (base?.implicit) {
    const imp = base.implicit;
    const avg = (re: RegExp) => {
      const m = re.exec(imp);
      if (!m) return 0;
      return m[2] ? Math.floor((Number(m[1]) + Number(m[2])) / 2) : Number(m[1]);
    };
    const allRes = avg(/\+\(?(\d+)(?:-(\d+))?\)?% to all Elemental Resistances/);
    for (const el of ELEMENTAL) resNeed[el] = Math.max(0, resNeed[el] - allRes - avg(new RegExp(`\\+\\(?(\\d+)(?:-(\\d+))?\\)?% to ${el} Resistance`, "i")));
    resNeed.chaos = Math.max(0, resNeed.chaos - avg(/\+\(?(\d+)(?:-(\d+))?\)?% to Chaos Resistance/));
    const allAttr = avg(/\+\(?(\d+)(?:-(\d+))?\)? to all Attributes/);
    for (const a of ATTRS) {
      const name = { str: "Strength", dex: "Dexterity", int: "Intelligence" }[a];
      attrNeed[a] = Math.max(0, attrNeed[a] - allAttr - avg(new RegExp(`\\+\\(?(\\d+)(?:-(\\d+))?\\)? to ${name}`)));
    }
  }

  // ---- Suffixes ----
  const suffixes: Target[] = [];
  const addSuffix = (t: Target | null) => {
    if (t) suffixes.push(t);
  };
  const elementalNeeds = ELEMENTAL.filter((e) => resNeed[e] > 0);
  const allRes = target(data, tags, "allRes", "must", "", undefined);
  const remaining = { ...resNeed };
  if (allRes && elementalNeeds.length >= 2) {
    const shared = Math.min(...elementalNeeds.map((e) => resNeed[e]));
    const t = target(data, tags, "allRes", "must", `Covers ${elementalNeeds.join(", ")} at once`, Math.min(shared, allRes.tiers[0].max));
    addSuffix(t);
    const got = t?.enough?.min ?? 0;
    for (const e of elementalNeeds) remaining[e] = Math.max(0, remaining[e] - got);
  }
  for (const el of [...ELEMENTAL].sort((a, b) => remaining[b] - remaining[a])) {
    if (remaining[el] <= 0) continue;
    const t = target(data, tags, RES_FAMILY[el], "must", resReason(el, def.res[el], replacing[el], profile.res[el].total - profile.res[el].target), remaining[el]);
    if (!t) continue;
    if (remaining[el] > t.tiers[0].max) {
      leftovers.push(`${remaining[el] - t.tiers[0].max}% ${el} resistance is still missing after a T1 roll: get it on another slot.`);
      t.need = t.tiers[0].max;
      t.enough = t.tiers[0];
    }
    addSuffix(t);
  }
  // Attributes
  const attrNeeds = ATTRS.filter((a) => attrNeed[a] > 0);
  const allAttr = target(data, tags, "allAttr", "must", "", undefined);
  const attrLeft = { ...attrNeed };
  if (allAttr && attrNeeds.length >= 2) {
    const t = target(data, tags, "allAttr", "must", "You are short on several attributes", Math.min(...attrNeeds.map((a) => attrNeed[a]), allAttr.tiers[0].max));
    addSuffix(t);
    for (const a of attrNeeds) attrLeft[a] = Math.max(0, attrLeft[a] - (t?.enough?.min ?? 0));
  }
  for (const a of ATTRS) {
    if (attrLeft[a] <= 0) continue;
    const name = FAMILY_LABEL[ATTR_FAMILY[a]];
    const t = target(data, tags, ATTR_FAMILY[a], "must", `${name} requirement not met (gear and gems)`, attrLeft[a]);
    if (t) addSuffix(t);
    else leftovers.push(`${attrLeft[a]} ${name.toLowerCase()} needed, but it cannot roll on this base: look at rings, amulet or belt.`);
  }
  // Chaos resistance is wanted, not required.
  if (resNeed.chaos > 0) {
    addSuffix(target(data, tags, "chaosRes", "good", `Chaos resistance is ${resNeed.chaos}% below your target`, resNeed.chaos));
  }
  // Playstyle suffixes.
  if (profile.playstyle === "attack") addSuffix(target(data, tags, "attackSpeed", "good", "Attack build: more attack speed"));
  if (profile.playstyle === "spell") addSuffix(target(data, tags, "castSpeed", "good", "Spell build: more cast speed"));
  // Spare suffixes: extra resistances make the next upgrades easier.
  if (suffixes.length < MAX_AFFIXES) {
    for (const el of ELEMENTAL) {
      if (suffixes.length >= MAX_AFFIXES) break;
      if (suffixes.some((s) => s.family === RES_FAMILY[el] || s.family === "allRes")) continue;
      addSuffix(target(data, tags, RES_FAMILY[el], "optional", "Spare suffix: extra resistance gives room on your next upgrades"));
    }
  }

  // ---- Prefixes ----
  const prefixes: Target[] = [];
  const addPrefix = (t: Target | null) => {
    if (t) prefixes.push(t);
  };
  if (slot === "Boots") addPrefix(target(data, tags, "moveSpeed", "must", "Movement speed is the first thing boots need"));
  if (profile.pool !== "es") addPrefix(target(data, tags, "life", "must", profile.pool === "life" ? "Life build: life on every piece" : "Hybrid build: life and energy shield"));
  if (profile.pool !== "life") {
    if (isArmour && canRollFamily(data, tags, "esPct") && (defence === "int_armour")) addPrefix(target(data, tags, "esPct", "must", "Energy shield build: local % energy shield scales the base"));
    addPrefix(target(data, tags, "es", "must", "Energy shield build: flat energy shield"));
  }
  if (isArmour && defence) {
    for (const f of DEFENCE_PREFIXES[defence]) {
      if (prefixes.some((p) => p.family === f)) continue;
      addPrefix(target(data, tags, f, "good", "Scales the defences of your base"));
    }
  }
  if (profile.playstyle === "minion") addPrefix(target(data, tags, "spirit", "good", "Minion build: spirit for more minions"));
  if (slot === "Ring" || slot === "Amulet" || slot === "Belt") {
    if (!prefixes.some((p) => p.family === "mana")) addPrefix(target(data, tags, "mana", "optional", "Mana helps if your skills run dry"));
  }

  // Keep 3 of each: the rest moves to leftovers.
  const rank: Record<Priority, number> = { must: 0, good: 1, optional: 2 };
  const fit = (list: Target[], side: string) => {
    const sorted = [...list].sort((a, b) => rank[a.priority] - rank[b.priority]);
    for (const t of sorted.slice(MAX_AFFIXES)) {
      if (t.priority === "must") leftovers.push(`No ${side} left for ${FAMILY_LABEL[t.family].toLowerCase()}${t.need ? ` (${t.need})` : ""}: put it on another slot.`);
    }
    return sorted.slice(0, MAX_AFFIXES);
  };
  const keptPrefixes = fit(prefixes, "prefix");
  const keptSuffixes = fit(suffixes, "suffix");

  const musts = [...keptPrefixes, ...keptSuffixes].filter((t) => t.priority === "must");
  const itemLevel = {
    enough: Math.max(1, ...musts.map((t) => (t.enough ?? t.tiers[Math.min(2, t.tiers.length - 1)]).mod.level)),
    best: Math.max(1, ...musts.map((t) => t.tiers[0].mod.level)),
  };

  const wanted = new Set([...keptPrefixes, ...keptSuffixes].map((t) => t.family));
  const essence = pickEssence(data, slot, musts, itemLevel.best, false);
  const perfectEssence = pickEssence(data, slot, [...keptPrefixes, ...keptSuffixes], 100, true);

  const guide: CraftGuide = {
    slot,
    defence,
    bases,
    prefixes: keptPrefixes,
    suffixes: keptSuffixes,
    leftovers,
    itemLevel,
    essence,
    perfectEssence,
    steps: [],
    tradeFilters: [],
  };
  guide.steps = craftSteps(guide, wanted);
  guide.tradeFilters = tradeFilters(guide, resNeed);
  return guide;
}

function resReason(el: Element, missing: number, replaced: number, over: number): string {
  const name = `${el[0].toUpperCase()}${el.slice(1)} resistance`;
  if (missing > 0 && replaced > 0) return `${name}: ${missing}% missing, plus the ${replaced}% your current item gives`;
  if (missing > 0) return `${name} is ${missing}% below the cap`;
  return over > 0
    ? `${name}: your current item gives ${replaced}% and you only have ${over}% to spare`
    : `${name}: your current item gives ${replaced}% and you have none to spare`;
}

function canRollFamily(data: CraftData, tags: string[], family: Family) {
  return data.mods.some((m) => m.family === family && canRoll(m, tags));
}

// Corrupted / league essences work differently (they replace a mod on a rare); left out of the guide.
const SPECIAL_ESSENCES = new Set(["Hysteria", "Delirium", "Horror", "Insanity", "Abyss", "Breach"]);

/** Highest essence tier that guarantees one of the targets (in priority order) on this slot. */
function pickEssence(data: CraftData, slot: CraftSlot, targets: Target[], maxLevel: number, perfect: boolean) {
  for (const t of targets) {
    const matches = data.essences
      .filter((e) => (perfect ? /^Perfect Essence of/ : /^(Lesser |Greater )?Essence of/).test(e.name) && !SPECIAL_ESSENCES.has(e.type))
      .map((e) => ({ essence: e, mod: e.perSlot[slot] }))
      .filter((x): x is { essence: Essence; mod: EssenceMod } => !!x.mod && x.mod.family === t.family && x.mod.level <= maxLevel)
      .sort((a, b) => b.essence.tierLevel - a.essence.tierLevel);
    if (matches[0]) return matches[0];
  }
  return undefined;
}

const tierText = (t: Target) => {
  const tier = t.enough ?? t.tiers[Math.min(2, t.tiers.length - 1)];
  return `${FAMILY_LABEL[t.family].toLowerCase()} T${tier.tier}+ (${tier.mod.text})`;
};

function craftSteps(g: CraftGuide, wanted: Set<Family>): CraftStep[] {
  const steps: CraftStep[] = [];
  const base = g.bases[0]?.base;
  const musts = [...g.prefixes, ...g.suffixes].filter((t) => t.priority === "must");
  const mustP = g.prefixes.filter((t) => t.priority === "must");
  const mustS = g.suffixes.filter((t) => t.priority === "must");

  steps.push({
    title: "Get the base",
    detail: base
      ? `A normal (white) ${base.name} with item level ${g.itemLevel.enough} or more. Item level ${g.itemLevel.best}+ can roll T1 of every must-have mod below.`
      : `A normal (white) base with item level ${g.itemLevel.enough} or more.`,
  });

  if (g.essence) {
    const { essence, mod } = g.essence;
    steps.push({
      title: "Make it magic",
      detail:
        "Orb of Transmutation, then Orb of Augmentation. Keep the item if one of the two mods is on your list; if both are useless, start again on another white base (they are cheap).",
    });
    steps.push({
      title: `Make it rare with ${essence.name}`,
      detail: `Lesser, normal and Greater essences turn a magic item rare and add a guaranteed mod. Here: ${mod.text}. A higher essence tier gives a higher tier of that mod.`,
    });
  } else {
    steps.push({
      title: "Make it magic, then rare",
      detail: `Orb of Transmutation and Orb of Augmentation until one magic mod is on your list (ideally ${musts[0] ? tierText(musts[0]) : "a must-have"}), then a Regal Orb. Omen of Sinistral Coronation forces the Regal to add a prefix, Omen of Dextral Coronation a suffix.`,
    });
  }

  steps.push({
    title: "Fill it with Exalted Orbs",
    detail: `Each Exalted Orb adds one random mod (up to 3 prefixes and 3 suffixes). Still missing ${
      mustP.length ? `prefixes (${mustP.map((t) => FAMILY_LABEL[t.family].toLowerCase()).join(", ")})` : "nothing on the prefix side"
    } and ${mustS.length ? `suffixes (${mustS.map((t) => FAMILY_LABEL[t.family].toLowerCase()).join(", ")})` : "nothing on the suffix side"}? Omen of Sinistral Exaltation makes the next Exalt add a prefix, Omen of Dextral Exaltation a suffix. On high item levels, Perfect Exalted Orbs only add mods of modifier level 50+, which skips the low tiers.`,
  });

  steps.push({
    title: "Fix a bad mod",
    detail:
      "Chaos Orb: removes one random mod and adds a new one. Omen of Whittling makes it remove the lowest-level mod; Omen of Sinistral or Dextral Erasure limits it to prefixes or suffixes. Orb of Annulment removes a mod without adding one (Omen of Sinistral or Dextral Annulment to pick the side), then Exalt again.",
  });

  if (g.perfectEssence && wanted.has(g.perfectEssence.mod.family as Family)) {
    const { essence, mod } = g.perfectEssence;
    steps.push({
      title: `Endgame: ${essence.name}`,
      detail: `On a rare item, it removes a random mod and adds ${mod.text}. Omen of Sinistral or Dextral Crystallisation chooses whether a prefix or a suffix is removed.`,
    });
  }

  steps.push({
    title: "Know when to stop",
    detail: `Done when it has: ${musts.map(tierText).join("; ") || "your must-have mods"}. Every extra perfect mod costs much more than the last one${
      g.leftovers.length ? ", and the leftovers below belong on another slot" : ""
    }. Fracturing Orb (item with 4+ mods, desecrated mods excluded) locks one random mod for good: only worth it before an expensive step.`,
  });
  return steps;
}

function tradeFilters(g: CraftGuide, resNeed: Record<Element, number>): string[] {
  const f: string[] = [];
  const base = g.bases[0]?.base;
  if (base) f.push(g.defence ? `Item category: ${g.slot}, base defences like ${base.name}` : `Base type: ${base.name} (or any ${g.slot.toLowerCase()})`);
  const elemental = resNeed.fire + resNeed.cold + resNeed.lightning;
  if (elemental > 0) f.push(`Pseudo: +# total elemental resistance ≥ ${elemental}`);
  for (const el of ELEMENTAL) if (resNeed[el] > 0) f.push(`Pseudo: +#% total ${el} resistance ≥ ${resNeed[el]}`);
  for (const t of [...g.prefixes, ...g.suffixes]) {
    if (t.priority !== "must" || /Res$/.test(t.family)) continue;
    const tier = t.enough ?? t.tiers[Math.min(2, t.tiers.length - 1)];
    f.push(`${FAMILY_LABEL[t.family]} ≥ ${t.need ?? tier.min}`);
  }
  return f;
}
