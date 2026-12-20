// Reference prices (poe.ninja, through our /api/prices) for items that have one:
// currency and other stackables, gems, runes, uniques.

import type { PriceEntry, PriceGroup, PriceList } from "../../server/pricesProxy";
import type { ParsedItem } from "./parse";

export type { PriceEntry, PriceList };

const cache = new Map<string, Promise<PriceList>>();

export function loadPrices(group: PriceGroup, league?: string): Promise<PriceList> {
  const key = `${group}|${league ?? ""}`;
  let p = cache.get(key);
  if (!p) {
    const qs = new URLSearchParams({ group });
    if (league) qs.set("league", league);
    p = fetch(`/api/prices?${qs}`).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? `Prices unavailable (HTTP ${r.status}).`);
      return data as PriceList;
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Items priced by name rather than by their mods. */
export function priceGroupFor(item: Pick<ParsedItem, "rarity" | "itemClass">): PriceGroup | null {
  if (item.rarity === "Unique") return "uniques";
  if (item.rarity === "Currency" || item.rarity === "Gem") return "exchange";
  if (/Gem|Rune|Soul Core|Talisman|Omen|Fragment|Splinter|Catalyst|Distilled|Essence|Idol/i.test(item.itemClass)) return "exchange";
  return null;
}

const norm = (s: string) => s.trim().toLowerCase();

export function findPrice(entries: PriceEntry[], name: string, baseType?: string, corrupted = false): PriceEntry | undefined {
  const matches = entries.filter((e) => norm(e.name) === norm(name) && (!baseType || !e.baseType || norm(e.baseType) === norm(baseType)));
  if (!matches.length) return undefined;
  const sameState = matches.filter((e) => Boolean(e.corrupted) === corrupted);
  const pool = sameState.length ? sameState : matches;
  // Several variants (e.g. different rolls): show the one with the most listings.
  return pool.reduce((a, b) => ((b.listings ?? 0) > (a.listings ?? 0) ? b : a));
}

export function searchPrices(entries: PriceEntry[], query: string, limit = 12): PriceEntry[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const starts = entries.filter((e) => norm(e.name).startsWith(q));
  const contains = entries.filter((e) => !norm(e.name).startsWith(q) && (norm(e.name).includes(q) || norm(e.baseType ?? "").includes(q)));
  return [...starts, ...contains].slice(0, limit);
}

/** "1.4 div" above one Divine Orb, otherwise Exalted Orbs (or Chaos when no exalted rate is known). */
export function formatPrice(divine: number, rates: Record<string, number>): string {
  if (divine >= 1) return `${divine >= 10 ? Math.round(divine) : Math.round(divine * 10) / 10} div`;
  const ex = rates.exalted;
  if (ex) {
    const v = divine * ex;
    return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} ex`;
  }
  const c = rates.chaos;
  if (c) return `${Math.round(divine * c * 10) / 10} chaos`;
  return `${divine.toFixed(3)} div`;
}
