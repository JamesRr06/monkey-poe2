// The list of item stats the official trade site knows (id <-> text), used to
// turn mod lines into a trade search and to suggest mods in the guided form.
// One request to pathofexile.com per day at most: the Pages Function caches the answer.
// The trade API is not an officially supported GGG API; the site works without it,
// only with less precise trade links.

const STATS_URL = "https://www.pathofexile.com/api/trade2/data/stats";
const USER_AGENT = "monkey-poe2/0.1 (free fan-made PoE2 helper website; github.com/JamesRr06/monkey-poe2)";

export interface TradeStat {
  id: string;
  text: string;
  /** explicit, implicit, rune, desecrated, pseudo… */
  type: string;
}

export interface ProxyResult {
  status: number;
  body: string;
  headers: Record<string, string>;
}

export function slimStats(data: unknown): TradeStat[] {
  const out: TradeStat[] = [];
  const groups = (data as { result?: { entries?: { id?: string; text?: string; type?: string }[] }[] })?.result ?? [];
  for (const g of groups) {
    for (const e of g.entries ?? []) {
      if (e.id && e.text && e.type) out.push({ id: e.id, text: e.text, type: e.type });
    }
  }
  return out;
}

export async function fetchStats(fetchImpl: typeof fetch = fetch): Promise<ProxyResult> {
  const headers = { "content-type": "application/json; charset=utf-8" };
  try {
    const res = await fetchImpl(STATS_URL, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    if (!res.ok) return { status: 502, body: JSON.stringify({ error: `Trade site answered HTTP ${res.status}.` }), headers };
    const stats = slimStats(await res.json());
    if (!stats.length) return { status: 502, body: JSON.stringify({ error: "Trade site returned no stats." }), headers };
    return { status: 200, body: JSON.stringify({ stats }), headers: { ...headers, "cache-control": "public, max-age=86400" } };
  } catch {
    return { status: 502, body: JSON.stringify({ error: "Could not reach the trade site." }), headers };
  }
}
