import { useEffect, useMemo, useState } from "react";
import { ItemParseError, parseItem, splitItems, toTemplate, type ParsedItem } from "../lib/item/parse";
import { findPrice, formatPrice, loadPrices, priceGroupFor, searchPrices, type PriceEntry, type PriceList } from "../lib/item/prices";
import { buildTradeQuery, defaultChoices, StatIndex, tradeSearchUrl, type ModChoice, type TradeStat } from "../lib/item/trade";

type Mode = "paste" | "form" | "name";

let statsPromise: Promise<StatIndex | null> | null = null;
function loadStats(): Promise<StatIndex | null> {
  // Live list through our backend, else the copy saved in the repository (npm run stats:update).
  const get = (url: string) =>
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { stats?: TradeStat[] } | null) => (d?.stats?.length ? new StatIndex(d.stats) : null))
      .catch(() => null);
  statsPromise ??= get("/api/stats").then((live) => live ?? get("/data/trade-stats.json"));
  return statsPromise;
}

export function PriceCheck() {
  const [mode, setMode] = useState<Mode>("paste");
  const [stats, setStats] = useState<StatIndex | null | undefined>(undefined);
  const [leagues, setLeagues] = useState<string[]>([]);
  const [league, setLeague] = useState<string>("");

  useEffect(() => {
    void loadStats().then(setStats);
    loadPrices("exchange")
      .then((l) => {
        setLeagues(l.leagues);
        setLeague((cur) => cur || l.league);
      })
      .catch(() => undefined);
  }, []);

  return (
    <section className="card pricing">
      <div className="title-row">
        <h2>Price an item</h2>
        {leagues.length > 0 && (
          <label className="league">
            League{" "}
            <select value={league} onChange={(e) => setLeague(e.target.value)}>
              {leagues.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === "paste"} onClick={() => setMode("paste")}>Paste from game (PC)</button>
        <button role="tab" aria-selected={mode === "form"} onClick={() => setMode("form")}>Describe it (PS5)</button>
        <button role="tab" aria-selected={mode === "name"} onClick={() => setMode("name")}>Search by name</button>
      </div>
      {stats === null && mode !== "name" && (
        <p className="warning small">
          The trade site's list of mods could not be loaded, so trade links will search by base type only.
        </p>
      )}
      {mode === "paste" && <PasteMode stats={stats ?? undefined} league={league} />}
      {mode === "form" && <FormMode stats={stats ?? undefined} league={league} />}
      {mode === "name" && <NameMode league={league} />}
    </section>
  );
}

function PasteMode({ stats, league }: { stats?: StatIndex; league: string }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => {
    if (!text.trim()) return { items: [] as ParsedItem[], error: null as string | null, duplicates: 0 };
    const chunks = splitItems(text);
    const duplicates = text.split("Item Class:").length - 1 - chunks.length;
    try {
      return { items: chunks.map(parseItem), error: null, duplicates };
    } catch (e) {
      return { items: [], error: e instanceof ItemParseError ? e.message : String(e), duplicates };
    }
  }, [text]);

  return (
    <div className="mode">
      <label htmlFor="item-text">
        In game, hover an item and press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd> (or <kbd>Ctrl</kbd>+<kbd>C</kbd>), then paste it here.
      </label>
      <textarea
        id="item-text"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Item Class: Two Hand Swords\nRarity: Rare\n…"}
        spellCheck={false}
      />
      {parsed.error && <p className="error" role="alert">{parsed.error}</p>}
      {parsed.duplicates > 0 && (
        <p className="muted small">The same item was pasted more than once; duplicates were ignored.</p>
      )}
      {parsed.items.map((item, i) => (
        <ItemResult key={`${i}-${item.name}-${item.baseType}`} item={item} stats={stats} league={league} />
      ))}
    </div>
  );
}

const RARITIES = ["Rare", "Magic", "Normal", "Unique"];
const CLASSES = [
  "Body Armours", "Helmets", "Gloves", "Boots", "Shields", "Foci", "Quivers", "Amulets", "Rings", "Belts", "Jewels",
  "One Hand Maces", "Two Hand Maces", "One Hand Swords", "Two Hand Swords", "One Hand Axes", "Two Hand Axes", "Spears",
  "Quarterstaves", "Bows", "Crossbows", "Wands", "Staves", "Sceptres", "Claws", "Daggers", "Flails", "Charms", "Flasks",
];

function FormMode({ stats, league }: { stats?: StatIndex; league: string }) {
  const [rarity, setRarity] = useState("Rare");
  const [itemClass, setItemClass] = useState("");
  const [name, setName] = useState("");
  const [baseType, setBaseType] = useState("");
  const [itemLevel, setItemLevel] = useState("");
  const [lines, setLines] = useState<string[]>(["", "", ""]);
  const suggestions = useMemo(() => stats?.suggestions() ?? [], [stats]);

  const item: ParsedItem | null = useMemo(() => {
    if (!baseType.trim() && !name.trim()) return null;
    return {
      itemClass,
      rarity,
      name: name.trim() || undefined,
      baseType: baseType.trim(),
      properties: {},
      requires: {},
      sockets: [],
      itemLevel: itemLevel ? Number(itemLevel) : undefined,
      flags: [],
      mods: lines
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => ({ ...toTemplate(l), source: "explicit" })),
      unparsed: [],
      advanced: false,
    };
  }, [rarity, itemClass, name, baseType, itemLevel, lines]);

  return (
    <div className="mode">
      <p className="muted small">
        No copy on console: describe the item. Pick a mod from the suggestions, then replace each # with the number shown in game.
      </p>
      <div className="form-grid">
        <label>
          Rarity
          <select value={rarity} onChange={(e) => setRarity(e.target.value)}>
            {RARITIES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label>
          Item class
          <input list="item-classes" value={itemClass} onChange={(e) => setItemClass(e.target.value)} placeholder="Two Hand Swords" />
        </label>
        {rarity === "Unique" && (
          <label>
            Unique name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Headhunter" />
          </label>
        )}
        <label>
          Base type
          <input value={baseType} onChange={(e) => setBaseType(e.target.value)} placeholder="Tyrant Blade" />
        </label>
        <label>
          Item level
          <input inputMode="numeric" value={itemLevel} onChange={(e) => setItemLevel(e.target.value.replace(/\D/g, ""))} placeholder="82" />
        </label>
      </div>
      <datalist id="item-classes">{CLASSES.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="mod-suggestions">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      {rarity !== "Unique" && (
        <div className="mod-inputs">
          {lines.map((l, i) => (
            <input
              key={i}
              list="mod-suggestions"
              value={l}
              aria-label={`Mod ${i + 1}`}
              placeholder={i === 0 ? "+80 to maximum Life" : "another mod"}
              onChange={(e) => {
                const next = [...lines];
                next[i] = e.target.value;
                if (i === next.length - 1 && e.target.value && next.length < 8) next.push("");
                setLines(next);
              }}
            />
          ))}
        </div>
      )}
      {item && <ItemResult item={item} stats={stats} league={league} />}
    </div>
  );
}

function NameMode({ league }: { league: string }) {
  const [query, setQuery] = useState("");
  const [lists, setLists] = useState<PriceList[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!league) return;
    Promise.all([loadPrices("exchange", league), loadPrices("uniques", league)])
      .then(setLists)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [league]);

  const entries = useMemo(() => lists.flatMap((l) => l.entries), [lists]);
  const rates = lists[0]?.rates ?? {};
  const results = searchPrices(entries, query);

  return (
    <div className="mode">
      <label htmlFor="name-search">Currency, gems, runes, uniques… type at least 2 letters.</label>
      <input id="name-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Divine Orb" autoComplete="off" />
      {error && <p className="error">{error}</p>}
      {!error && !lists.length && <p className="muted small">Loading prices…</p>}
      {results.length > 0 && (
        <ul className="price-list">
          {results.map((e, i) => (
            <li key={`${e.name}-${e.baseType}-${i}`}>
              <span>
                {e.name}
                {e.baseType && <span className="muted"> · {e.baseType}</span>}
                {e.corrupted && <span className="muted"> · corrupted</span>}
              </span>
              <strong>{formatPrice(e.divine, rates)}</strong>
            </li>
          ))}
        </ul>
      )}
      {query.length >= 2 && lists.length > 0 && !results.length && <p className="muted small">No reference price for this name.</p>}
      <PriceSource list={lists[0]} />
    </div>
  );
}

function ItemResult({ item, stats, league }: { item: ParsedItem; stats?: StatIndex; league: string }) {
  const [choices, setChoices] = useState<ModChoice[]>(() => defaultChoices(item, stats));
  useEffect(() => setChoices(defaultChoices(item, stats)), [item, stats]);

  const group = priceGroupFor(item);
  const [reference, setReference] = useState<{ entry?: PriceEntry; list: PriceList } | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  useEffect(() => {
    setReference(null);
    setRefError(null);
    if (!group || !league) return;
    loadPrices(group, league)
      .then((list) => {
        const name = item.rarity === "Unique" ? item.name ?? "" : item.baseType;
        setReference({ entry: findPrice(list.entries, name, item.rarity === "Unique" ? item.baseType : undefined, item.flags.includes("Corrupted")), list });
      })
      .catch((e) => setRefError(e instanceof Error ? e.message : String(e)));
  }, [group, league, item]);

  const tradeUrl = league ? tradeSearchUrl(league, buildTradeQuery(item, choices)) : null;
  const rarityClass = item.rarity.toLowerCase();

  return (
    <article className="item-result">
      <header>
        <h3 className={`item-name ${rarityClass}`}>
          {item.name && <span>{item.name}</span>}
          <span>{item.baseType || "Unknown base"}</span>
        </h3>
        <p className="muted small">
          {[item.itemClass, item.rarity, item.itemLevel && `Item level ${item.itemLevel}`, item.physicalDps && `${item.physicalDps} physical DPS`, ...item.flags]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>

      {group ? (
        <div className="reference">
          {refError && <p className="error small">{refError}</p>}
          {!refError && !reference && <p className="muted small">Looking up the price…</p>}
          {reference?.entry && (
            <p>
              <strong className="price">{formatPrice(reference.entry.divine, reference.list.rates)}</strong>
              {reference.entry.listings !== undefined && <span className="muted small"> · {reference.entry.listings} listings</span>}
            </p>
          )}
          {reference && !reference.entry && <p className="muted small">poe.ninja has no price for this item.</p>}
          <PriceSource list={reference?.list} />
        </div>
      ) : (
        <p className="muted small">
          Rare and magic items have no reference price: their value depends on the mods. Tick the mods that matter, then open
          the search on the trade site to see similar items for sale.
        </p>
      )}

      {choices.length > 0 && (
        <ul className="mods">
          {choices.map((c, i) => (
            <li key={i}>
              <label className={c.statId ? "" : "muted"}>
                <input
                  type="checkbox"
                  checked={c.selected}
                  disabled={!c.statId}
                  onChange={(e) => setChoices(choices.map((x, j) => (j === i ? { ...x, selected: e.target.checked } : x)))}
                />
                <span>{c.mod.text}</span>
              </label>
              <span className="mod-meta">
                {c.mod.source !== "explicit" && <span className={`badge ${c.mod.source}`}>{c.mod.source}</span>}
                {c.mod.tier !== undefined && <span className="badge">T{c.mod.tier}</span>}
                {c.statId && c.min !== undefined && (
                  <input
                    className="min"
                    inputMode="decimal"
                    aria-label="Minimum value in the search"
                    value={c.min}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setChoices(choices.map((x, j) => (j === i ? { ...x, min: Number.isFinite(v) ? v : x.min } : x)));
                    }}
                  />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {item.unparsed.length > 0 && (
        <p className="warning small">Not understood: {item.unparsed.join(" / ")}</p>
      )}
      {tradeUrl && (
        <a className="button" href={tradeUrl} target="_blank" rel="noreferrer">
          Open the search on the trade site
        </a>
      )}
    </article>
  );
}

function PriceSource({ list }: { list?: PriceList }) {
  if (!list) return null;
  return (
    <p className="muted small">
      Prices from <a href="https://poe.ninja/poe2/economy" target="_blank" rel="noreferrer">poe.ninja</a>, {list.league}, refreshed about hourly
      {list.rates.exalted ? ` · 1 div = ${Math.round(list.rates.exalted)} ex` : ""}.
    </p>
  );
}
