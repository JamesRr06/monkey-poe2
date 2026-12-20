// Builds an official trade site search (pathofexile.com/trade2) for an item.
// The site does the search itself, in the player's browser: we never call the
// trade search API, so there is no shared rate limit to exhaust.

import type { ItemMod, ParsedItem } from "./parse";

export interface TradeStat {
  id: string;
  text: string;
  type: string;
}

export interface ModChoice {
  mod: ItemMod;
  /** Trade stat id, when one matched. */
  statId?: string;
  /** Minimum value put in the search (90 % of the item's value). */
  min?: number;
  selected: boolean;
}

/** Lower-case, no leading "+", game markup "[Ward|Runic Ward]" reduced to its shown words. */
export function normalizeStatText(text: string): string {
  return text
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1")
    .replace(/[+-]#/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export class StatIndex {
  private byText = new Map<string, TradeStat[]>();

  constructor(readonly stats: TradeStat[]) {
    for (const s of stats) {
      const key = normalizeStatText(s.text);
      const list = this.byText.get(key);
      if (list) list.push(s);
      else this.byText.set(key, [s]);
    }
  }

  /** Finds the stat for a mod line, preferring the mod's own origin (rune, implicit…), then explicit. */
  find(template: string, source: string): TradeStat | undefined {
    const candidates = this.byText.get(normalizeStatText(template));
    if (!candidates) return undefined;
    const order = [source, "explicit", "implicit"];
    for (const type of order) {
      const hit = candidates.find((c) => c.type === type);
      if (hit) return hit;
    }
    return candidates.find((c) => c.type !== "pseudo") ?? candidates[0];
  }

  /** Texts offered in the guided form, explicit mods first. */
  suggestions(): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const type of ["explicit", "implicit", "rune", "desecrated"]) {
      for (const s of this.stats) {
        if (s.type !== type || seen.has(s.text)) continue;
        seen.add(s.text);
        out.push(s.text.replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2").replace(/\[([^\]]+)\]/g, "$1"));
      }
    }
    return out;
  }
}

export function searchValue(mod: ItemMod): number | undefined {
  if (!mod.values.length) return undefined;
  const avg = mod.values.reduce((a, v) => a + v.value, 0) / mod.values.length;
  if (avg <= 0) return undefined;
  const min = avg * 0.9;
  return min >= 10 ? Math.floor(min) : Math.floor(min * 10) / 10;
}

/** Which mods go into the search by default: the item's own rolls, not runes or implicits, best tiers first. */
export function defaultChoices(item: ParsedItem, index?: StatIndex): ModChoice[] {
  return item.mods.map((mod) => {
    const stat = index?.find(mod.template, mod.source);
    const own = mod.source !== "rune" && mod.source !== "implicit" && mod.source !== "enchant";
    const goodTier = mod.tier === undefined || mod.tier <= 3;
    return {
      mod,
      statId: stat?.id,
      min: searchValue(mod),
      selected: Boolean(stat) && own && goodTier,
    };
  });
}

export function buildTradeQuery(item: ParsedItem, choices: ModChoice[]): object {
  const query: Record<string, unknown> = { status: { option: "online" } };
  if (item.rarity === "Unique" && item.name) {
    query.name = item.name;
    query.type = item.baseType;
  } else {
    // A magic item's second line mixes its affix names with the base type, so it is left out.
    if (item.baseType && item.rarity !== "Magic") query.type = item.baseType;
    const filters = choices
      .filter((c) => c.selected && c.statId)
      .map((c) => ({ id: c.statId, ...(c.min !== undefined ? { value: { min: c.min } } : {}) }));
    if (filters.length) query.stats = [{ type: "and", filters }];
    query.filters = { type_filters: { filters: { rarity: { option: "nonunique" } } } };
  }
  return { query, sort: { price: "asc" } };
}

export function tradeSearchUrl(league: string, query: object): string {
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(query))}`;
}
