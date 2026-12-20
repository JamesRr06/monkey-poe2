// Reads the text Path of Exile 2 puts on the clipboard when a player presses
// Ctrl+C (simple) or Ctrl+Alt+C (advanced: prefix/suffix, tier, tags, ranges)
// over an item. English client only.

export type ModSource =
  | "explicit"
  | "implicit"
  | "rune"
  | "enchant"
  | "crafted"
  | "desecrated"
  | "fractured"
  | "corrupted"
  | (string & {});

export interface ModValue {
  value: number;
  min?: number;
  max?: number;
}

export interface ItemMod {
  /** The line with every number replaced by "#", e.g. "+# to Accuracy Rating". */
  template: string;
  /** The line as shown in game, without range brackets. */
  text: string;
  values: ModValue[];
  source: ModSource;
  slot?: "prefix" | "suffix";
  name?: string;
  tier?: number;
  tags?: string[];
}

export interface ParsedItem {
  itemClass: string;
  rarity: string;
  name?: string;
  baseType: string;
  properties: Record<string, string>;
  requires: Record<string, number>;
  sockets: string[];
  itemLevel?: number;
  quality?: number;
  flags: string[];
  mods: ItemMod[];
  /** Lines the parser did not understand. Shown to the player, never dropped silently. */
  unparsed: string[];
  physicalDps?: number;
  /** True when the text came from Ctrl+Alt+C (tiers and ranges available). */
  advanced: boolean;
}

export class ItemParseError extends Error {}

const SEPARATOR = "--------";
const MOD_HEADER =
  /^\{ (?:(?<kind>[A-Za-z ]*?) )?(?<slot>Prefix|Suffix|Implicit|Unique|Rune|Enchant) Modifier(?: "(?<name>[^"]+)")?(?: \((?:Tier|Rank): (?<tier>\d+)\))?(?: [—–-] (?<tags>[^}]*?))? \}$/;
const NUMBER = /([+-]?\d+(?:\.\d+)?)(?:\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\))?/g;
const LINE_SOURCE = / \((rune|enchant|implicit|crafted|desecrated|fractured)\)$/;
const FLAGS = new Set(["Corrupted", "Unidentified", "Mirrored", "Sanctified", "Split"]);
const KNOWN_KEYS = /^(Requires|Sockets|Item Level|Quality|Stack Size|Level|Charm Slots|Spirit|Limited to|Radius|Unmodifiable)\b/;

/** Splits a paste into items (players often paste the same item several times) and drops exact duplicates. */
export function splitItems(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const items: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line.startsWith("Item Class:") && current.some((l) => l.trim())) {
      items.push(current.join("\n").trim());
      current = [];
    }
    current.push(line);
  }
  if (current.some((l) => l.trim())) items.push(current.join("\n").trim());
  return [...new Set(items)];
}

/** "+235(168-236) to Accuracy Rating" -> template "+# to Accuracy Rating", values [{235, 168, 236}] */
export function toTemplate(line: string): { template: string; text: string; values: ModValue[] } {
  const values: ModValue[] = [];
  const template = line.replace(NUMBER, (_m, v: string, lo?: string, hi?: string) => {
    const mv: ModValue = { value: Number(v) };
    if (lo !== undefined && hi !== undefined) {
      mv.min = Number(lo);
      mv.max = Number(hi);
    }
    values.push(mv);
    return v.startsWith("+") ? "+#" : v.startsWith("-") ? "-#" : "#";
  });
  const text = line.replace(NUMBER, (_m, v: string) => v);
  return { template, text, values };
}

export function looksFrench(text: string): boolean {
  return /^(Classe d'objet|Classe d’objet|Rareté)\s*:/m.test(text);
}

export function parseItem(raw: string): ParsedItem {
  const text = raw.replace(/\r\n?/g, "\n").trim();
  if (looksFrench(text)) {
    throw new ItemParseError("This looks like a French game client. Only the English client is supported for now.");
  }
  if (!text.startsWith("Item Class:")) {
    throw new ItemParseError('This is not an item copied from the game. Hover the item in game, press Ctrl+C (or Ctrl+Alt+C), then paste here. The text starts with "Item Class:".');
  }

  const blocks = text
    .split(SEPARATOR)
    .map((b) => b.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()))
    .filter((b) => b.length);

  const item: ParsedItem = {
    itemClass: "",
    rarity: "",
    baseType: "",
    properties: {},
    requires: {},
    sockets: [],
    flags: [],
    mods: [],
    unparsed: [],
    advanced: false,
  };

  const head = blocks[0];
  const names: string[] = [];
  for (const line of head) {
    if (line.startsWith("Item Class:")) item.itemClass = line.slice(11).trim();
    else if (line.startsWith("Rarity:")) item.rarity = line.slice(7).trim();
    else names.push(line.trim());
  }
  if ((item.rarity === "Rare" || item.rarity === "Unique") && names.length >= 2) {
    item.name = names[0];
    item.baseType = names[1];
  } else {
    item.baseType = names[0] ?? "";
  }

  for (const block of blocks.slice(1)) {
    const first = block[0];
    if (block.every((l) => FLAGS.has(l.trim()))) {
      item.flags.push(...block.map((l) => l.trim()));
    } else if (first.startsWith("Requires:")) {
      for (const part of first.slice(9).split(",")) {
        const [a, b] = part.trim().split(" ");
        if (a === "Level") item.requires.level = Number(b);
        else if (b) item.requires[b] = Number(a);
      }
    } else if (first.startsWith("Sockets:")) {
      item.sockets = first.slice(8).trim().split(/\s+/).filter(Boolean);
    } else if (first.startsWith("Item Level:")) {
      item.itemLevel = Number(first.slice(11));
    } else if (block.some((l) => l.startsWith("{")) || block.every((l) => LINE_SOURCE.test(l))) {
      readMods(block, item);
    } else if (block.every((l) => /^[^:]+: .+/.test(l) || KNOWN_KEYS.test(l))) {
      for (const line of block) {
        const i = line.indexOf(":");
        if (i < 0) continue;
        item.properties[line.slice(0, i).trim()] = line.slice(i + 1).replace(/\((augmented|unmet)\)/g, "").trim();
      }
    } else if (item.rarity !== "Rare" && item.rarity !== "Magic" && item.rarity !== "Unique") {
      // Currency, gems and the like: descriptions and usage text. Not needed for pricing.
      continue;
    } else {
      // Simple Ctrl+C: explicit mods come without headers.
      readMods(block, item);
    }
  }

  const quality = item.properties.Quality?.match(/\d+/);
  if (quality) item.quality = Number(quality[0]);
  const pd = item.properties["Physical Damage"]?.match(/^(\d+)-(\d+)/);
  const aps = Number(item.properties["Attacks per Second"]);
  if (pd && aps) item.physicalDps = Math.round(((Number(pd[1]) + Number(pd[2])) / 2) * aps * 10) / 10;
  return item;
}

function readMods(block: string[], item: ParsedItem) {
  let header: RegExpMatchArray["groups"] | undefined;
  for (const raw of block) {
    const m = raw.match(MOD_HEADER);
    if (m) {
      header = m.groups;
      item.advanced = true;
      continue;
    }
    if (raw.startsWith("{")) {
      item.unparsed.push(raw);
      header = undefined;
      continue;
    }
    let line = raw;
    let source: ModSource = "explicit";
    const tag = line.match(LINE_SOURCE);
    if (tag) {
      source = tag[1];
      line = line.slice(0, tag.index);
    } else if (header?.slot === "Implicit") source = "implicit";
    else if (header?.slot === "Rune") source = "rune";
    else if (header?.slot === "Enchant") source = "enchant";
    else if (header?.kind) source = header.kind.trim().toLowerCase();

    const { template, text, values } = toTemplate(line);
    const mod: ItemMod = { template, text, values, source };
    if (header && (header.slot === "Prefix" || header.slot === "Suffix")) {
      mod.slot = header.slot === "Prefix" ? "prefix" : "suffix";
      if (header.name) mod.name = header.name;
      if (header.tier) mod.tier = Number(header.tier);
      mod.tags = (header.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    }
    item.mods.push(mod);
  }
}
