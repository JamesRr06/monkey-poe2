// Reference prices from poe.ninja, fetched server side as poe.ninja asks
// (https://poe.ninja/docs/api): one backend, descriptive User-Agent, few requests.
// Used by functions/api/prices.ts in production and by the Vite dev server.
// The Pages Function caches each answer for an hour; poe.ninja refreshes PoE2 data about hourly.

const NINJA = "https://poe.ninja/poe2/api/economy";
const USER_AGENT = "monkey-poe2/0.1 (free fan-made PoE2 helper website; github.com/JamesRr06/monkey-poe2)";

export const PRICE_GROUPS = {
  exchange: {
    endpoint: "exchange/current/overview",
    types: [
      "Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores", "Idols",
      "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks",
    ],
  },
  uniques: {
    endpoint: "stash/current/item/overview",
    types: [
      "UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels",
      "UniqueSanctumRelics", "UniqueTablets", "PrecursorTablets",
    ],
  },
} as const;

export type PriceGroup = keyof typeof PRICE_GROUPS;

export interface PriceEntry {
  name: string;
  baseType?: string;
  category: string;
  /** Price in Divine Orbs. */
  divine: number;
  listings?: number;
  corrupted?: boolean;
}

export interface PriceList {
  league: string;
  leagues: string[];
  /** How many Exalted / Chaos Orbs one Divine Orb is worth. */
  rates: Record<string, number>;
  fetchedAt: string;
  entries: PriceEntry[];
  /** Types poe.ninja did not answer for; the list is still usable. */
  missing: string[];
}

export interface ProxyResult {
  status: number;
  body: string;
  headers: Record<string, string>;
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}): ProxyResult => ({
  status,
  body: JSON.stringify(data),
  headers: { "content-type": "application/json; charset=utf-8", ...extra },
});

/* eslint-disable @typescript-eslint/no-explicit-any */
async function getJson(url: string, fetchImpl: typeof fetch): Promise<any> {
  const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function readExchange(data: any, category: string): { entries: PriceEntry[]; rates: Record<string, number> } {
  const names = new Map<string, string>();
  for (const it of [...(data?.core?.items ?? []), ...(data?.items ?? [])]) names.set(it.id, it.name);
  const entries: PriceEntry[] = [];
  for (const line of data?.lines ?? []) {
    const name = names.get(line.id);
    if (!name || typeof line.primaryValue !== "number") continue;
    entries.push({ name, category, divine: line.primaryValue });
  }
  return { entries, rates: data?.core?.rates ?? {} };
}

export function readUniques(data: any, category: string): { entries: PriceEntry[]; rates: Record<string, number> } {
  const entries: PriceEntry[] = [];
  for (const line of data?.lines ?? []) {
    if (!line.name || typeof line.primaryValue !== "number") continue;
    entries.push({
      name: line.name,
      baseType: line.baseType,
      category,
      divine: line.primaryValue,
      listings: line.listingCount,
      corrupted: Boolean(line.corrupted),
    });
  }
  return { entries, rates: data?.core?.rates ?? {} };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function fetchPrices(
  group: string,
  requestedLeague: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<ProxyResult> {
  if (!(group in PRICE_GROUPS)) return json({ error: `Unknown group. Use one of: ${Object.keys(PRICE_GROUPS).join(", ")}.` }, 400);
  const spec = PRICE_GROUPS[group as PriceGroup];

  let leagues: string[];
  try {
    leagues = ((await getJson(`${NINJA}/leagues`, fetchImpl)) as { id: string }[]).map((l) => l.id);
  } catch {
    return json({ error: "Could not reach poe.ninja. Try again in a minute." }, 502);
  }
  const league = requestedLeague && leagues.includes(requestedLeague) ? requestedLeague : leagues[0];
  if (!league) return json({ error: "poe.ninja lists no league right now." }, 502);

  const list: PriceList = { league, leagues, rates: {}, fetchedAt: new Date().toISOString(), entries: [], missing: [] };
  // A few requests at a time: poe.ninja asks clients to keep concurrency low.
  const queue = [...spec.types];
  const worker = async () => {
    for (let type = queue.shift(); type; type = queue.shift()) {
      const url = `${NINJA}/${spec.endpoint}?league=${encodeURIComponent(league)}&type=${type}`;
      try {
        const data = await getJson(url, fetchImpl);
        const { entries, rates } = group === "exchange" ? readExchange(data, type) : readUniques(data, type);
        list.entries.push(...entries);
        if (Object.keys(rates).length) list.rates = rates;
      } catch {
        list.missing.push(type);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  if (!list.entries.length) return json({ error: "poe.ninja returned no prices. Try again in a minute." }, 502);
  return json(list, 200, { "cache-control": "public, max-age=1800" });
}
