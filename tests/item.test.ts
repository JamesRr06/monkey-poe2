import { describe, expect, it } from "vitest";
import { ItemParseError, parseItem, splitItems, toTemplate } from "../src/lib/item/parse";
import { findPrice, formatPrice, priceGroupFor } from "../src/lib/item/prices";
import { buildTradeQuery, defaultChoices, normalizeStatText, searchValue, StatIndex, tradeSearchUrl } from "../src/lib/item/trade";
import { fetchPrices, readExchange, readUniques } from "../src/server/pricesProxy";
import { slimStats } from "../src/server/statsProxy";
import sword from "./fixtures/tyrant_blade.txt?raw";

describe("clipboard item parsing", () => {
  const item = parseItem(sword);

  it("reads the header and properties of a real Ctrl+Alt+C copy", () => {
    expect(item).toMatchObject({
      itemClass: "Two Hand Swords",
      rarity: "Rare",
      name: "Torment Bane",
      baseType: "Tyrant Blade",
      itemLevel: 82,
      quality: 20,
      sockets: ["S", "S"],
      requires: { level: 78, Str: 102, Dex: 73 },
      advanced: true,
    });
    expect(item.properties["Physical Damage"]).toBe("334-654");
    expect(item.physicalDps).toBe(592.8);
    expect(item.unparsed).toEqual([]);
  });

  it("reads every mod with its origin, tier, tags and ranges", () => {
    expect(item.mods.map((m) => [m.source, m.template])).toEqual([
      ["rune", "#% increased Physical Damage"],
      ["implicit", "Intimidate enemies in your Presence on kill"],
      ["explicit", "#% increased Physical Damage"],
      ["desecrated", "+# to Accuracy Rating"],
      ["crafted", "Adds # to # Physical Damage"],
      ["explicit", "+# to Dexterity"],
      ["explicit", "Gain # Mana per enemy killed"],
      ["explicit", "Leeches #% of Physical Damage as Life"],
    ]);
    expect(item.mods[3]).toMatchObject({ slot: "prefix", name: "Steady", tier: 4, tags: ["Attack"], text: "+235 to Accuracy Rating" });
    expect(item.mods[4].values).toEqual([{ value: 32, min: 21, max: 32 }, { value: 54, min: 36, max: 54 }]);
    expect(item.mods[7].values).toEqual([{ value: 6.19, min: 6, max: 6.9 }]);
  });

  it("drops duplicates when the same item is pasted several times", () => {
    const pasted = [sword, sword, sword, sword].join("\n\n");
    expect(splitItems(pasted)).toHaveLength(1);
    expect(splitItems(`${sword}\n\n${sword.replace("Torment Bane", "Other Name")}`)).toHaveLength(2);
  });

  it("reads a simple Ctrl+C copy without mod headers", () => {
    const simple = [
      "Item Class: Rings", "Rarity: Rare", "Grim Loop", "Ruby Ring", "--------", "Requires: Level 60", "--------",
      "Item Level: 75", "--------", "+28% to Fire Resistance (implicit)", "--------",
      "+80 to maximum Life", "+35% to Cold Resistance", "--------", "Corrupted",
    ].join("\n");
    const ring = parseItem(simple);
    expect(ring.advanced).toBe(false);
    expect(ring.flags).toEqual(["Corrupted"]);
    expect(ring.mods.map((m) => [m.source, m.template])).toEqual([
      ["implicit", "+#% to Fire Resistance"],
      ["explicit", "+# to maximum Life"],
      ["explicit", "+#% to Cold Resistance"],
    ]);
  });

  it("refuses text that is not an English item copy", () => {
    expect(() => parseItem("hello")).toThrow(ItemParseError);
    expect(() => parseItem("Classe d'objet: Anneaux\nRareté: Rare")).toThrow(/French/);
  });

  it("turns typed mod lines into templates (guided form)", () => {
    expect(toTemplate("Adds 10 to 20 Fire Damage")).toMatchObject({ template: "Adds # to # Fire Damage" });
    expect(toTemplate("-5% to Chaos Resistance").template).toBe("-#% to Chaos Resistance");
  });
});

describe("trade search", () => {
  const index = new StatIndex(
    slimStats({
      result: [
        { entries: [
          { id: "explicit.stat_phys", text: "#% increased Physical Damage", type: "explicit" },
          { id: "explicit.stat_acc", text: "# to Accuracy Rating", type: "explicit" },
          { id: "explicit.stat_adds", text: "Adds # to # Physical Damage", type: "explicit" },
          { id: "explicit.stat_dex", text: "+# to [Dexterity|Dexterity]", type: "explicit" },
          { id: "explicit.stat_leech", text: "Leeches #% of Physical Damage as Life", type: "explicit" },
        ] },
        { entries: [{ id: "rune.stat_phys", text: "#% increased Physical Damage", type: "rune" }] },
      ],
    }),
  );
  const item = parseItem(sword);
  const choices = defaultChoices(item, index);

  it("matches mods to trade stats, rune mods to rune stats", () => {
    expect(normalizeStatText("+# to [Dexterity|Dexterity]")).toBe("# to dexterity");
    expect(choices.map((c) => c.statId)).toEqual([
      "rune.stat_phys", undefined, "explicit.stat_phys", "explicit.stat_acc", "explicit.stat_adds", "explicit.stat_dex",
      undefined, "explicit.stat_leech",
    ]);
  });

  it("selects the item's own good rolls, not runes, implicits or low tiers", () => {
    expect(choices.filter((c) => c.selected).map((c) => c.statId)).toEqual([
      "explicit.stat_phys", "explicit.stat_adds", "explicit.stat_dex",
    ]);
  });

  it("searches from 90 % of the rolled value", () => {
    expect(searchValue(item.mods[2])).toBe(133);
    expect(searchValue(item.mods[4])).toBe(38); // average of 32 and 54 = 43, × 0.9
    expect(searchValue(item.mods[7])).toBe(5.5);
  });

  it("builds a trade site link", () => {
    const q = buildTradeQuery(item, choices) as { query: { type: string; stats: { filters: unknown[] }[] } };
    expect(q.query.type).toBe("Tyrant Blade");
    expect(q.query.stats[0].filters).toEqual([
      { id: "explicit.stat_phys", value: { min: 133 } },
      { id: "explicit.stat_adds", value: { min: 38 } },
      { id: "explicit.stat_dex", value: { min: 28 } },
    ]);
    const url = tradeSearchUrl("Conquerors of Wraeclast", q);
    expect(url.startsWith("https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast?q=")).toBe(true);
  });
});

describe("reference prices", () => {
  const exchange = {
    core: { items: [{ id: "divine", name: "Divine Orb" }], rates: { exalted: 300, chaos: 22.5 }, primary: "divine" },
    items: [{ id: "alch", name: "Orb of Alchemy" }],
    lines: [{ id: "alch", primaryValue: 0.004 }, { id: "divine", primaryValue: 1 }],
  };
  const uniques = {
    core: { items: [], rates: { exalted: 300 } },
    lines: [
      { name: "Headhunter", baseType: "Heavy Belt", primaryValue: 40, listingCount: 30, corrupted: false },
      { name: "Headhunter", baseType: "Heavy Belt", primaryValue: 35, listingCount: 5, corrupted: true },
    ],
  };

  it("reads poe.ninja exchange and unique answers", () => {
    expect(readExchange(exchange, "Currency").entries).toEqual([
      { name: "Orb of Alchemy", category: "Currency", divine: 0.004 },
      { name: "Divine Orb", category: "Currency", divine: 1 },
    ]);
    const u = readUniques(uniques, "UniqueAccessories").entries;
    expect(findPrice(u, "Headhunter", "Heavy Belt")?.divine).toBe(40);
    expect(findPrice(u, "headhunter", undefined, true)?.divine).toBe(35);
  });

  it("formats prices in divines or exalted orbs", () => {
    expect(formatPrice(12.4, { exalted: 300 })).toBe("12 div");
    expect(formatPrice(1.44, { exalted: 300 })).toBe("1.4 div");
    expect(formatPrice(0.004, { exalted: 300 })).toBe("1.2 ex");
  });

  it("knows which items are priced by name", () => {
    expect(priceGroupFor({ rarity: "Unique", itemClass: "Belts" })).toBe("uniques");
    expect(priceGroupFor({ rarity: "Currency", itemClass: "Stackable Currency" })).toBe("exchange");
    expect(priceGroupFor({ rarity: "Rare", itemClass: "Two Hand Swords" })).toBeNull();
  });

  it("proxies poe.ninja for the current league and caches the answer", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      const body = url.endsWith("/leagues") ? [{ id: "Conquerors of Wraeclast" }, { id: "Standard" }] : url.includes("type=Currency") ? exchange : { lines: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const res = await fetchPrices("exchange", null, fake);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("max-age");
    const body = JSON.parse(res.body);
    expect(body.league).toBe("Conquerors of Wraeclast");
    expect(body.rates.exalted).toBe(300);
    expect(calls.every((u) => u.startsWith("https://poe.ninja/poe2/api/economy/"))).toBe(true);
    expect((await fetchPrices("nope", null, fake)).status).toBe(400);
  });
});
