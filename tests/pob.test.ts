import { describe, expect, it } from "vitest";
import { BuildDecodeError, decodeBuildCode, encodeBuildCode } from "../src/lib/pob/decode";
import { resolveBuildLink } from "../src/lib/pob/links";
import { mainSkillName, parseBuildXml, parseItemText } from "../src/lib/pob/parse";
import { fetchBuildCode } from "../src/server/buildProxy";
import xml from "./fixtures/witch.xml?raw";


describe("PoB code decoding", () => {
  it("round-trips a code produced like PoB does (zlib + URL-safe base64)", async () => {
    const code = await encodeBuildCode(xml);
    expect(code).toMatch(/^e[JN]/); // zlib header, like real PoB codes ("eN")
    expect(code).not.toMatch(/[+/]/);
    expect(await decodeBuildCode(`  ${code.slice(0, 40)}\n${code.slice(40)}  `)).toBe(xml);
  });

  it("accepts pasted XML as-is", async () => {
    expect(await decodeBuildCode(xml)).toBe(xml.trim());
  });

  it("rejects text that is not a code", async () => {
    await expect(decodeBuildCode("hello world!")).rejects.toBeInstanceOf(BuildDecodeError);
    await expect(decodeBuildCode("eNqrVkrLz1eyUkrKSS1W0lFKSixWsqqGAA")).rejects.toBeInstanceOf(BuildDecodeError);
  });
});

describe("PoB2 XML parsing", () => {
  const build = parseBuildXml(xml);

  it("reads class, level and stats", () => {
    expect(build.className).toBe("Witch");
    expect(build.ascendancy).toBe("Blood Mage");
    expect(build.level).toBe(92);
    expect(build.stats.Life).toBe(4210);
    expect(build.stats.CombinedDPS).toBeCloseTo(1834567.25);
    expect(build.fullDps).toEqual([{ skill: "Essence Drain", dps: 900000 }]);
  });

  it("reads skills, skipping removed groups, and finds the main skill", () => {
    const groups = build.skillSets[0].groups;
    expect(groups).toHaveLength(2);
    expect(groups[0].gems.map((g) => [g.name, g.support, g.enabled])).toEqual([
      ["Essence Drain", false, true],
      ["Deliberation", true, true],
      ["Controlled Destruction", true, false],
    ]);
    expect(mainSkillName(build)).toBe("Essence Drain");
  });

  it("reads tree specs with weapon-set nodes", () => {
    expect(build.specs).toHaveLength(2);
    expect(build.activeSpec).toBe(0);
    expect(build.specs[0].nodes).toContain(54447);
    expect(build.specs[0].weaponSets).toEqual({ 1: [4739, 44871], 2: [18845] });
  });

  it("reads items and the active item set, ignoring empty slots", () => {
    const set = build.itemSets[0];
    expect(set.slots.map((s) => s.slot)).toEqual(["Gloves", "Helmet", "Boots"]);
    const gloves = build.items["1"];
    expect(gloves).toMatchObject({ rarity: "RARE", name: "Doom Grip", base: "Expert Plated Gauntlets" });
    expect(gloves.explicits).toEqual(["+90 to maximum Life", "+40% to Fire Resistance", "24% increased Armour"]);
    expect(build.items["2"].implicits).toEqual(["+12% to all Elemental Resistances"]);
    expect(build.items["3"]).toMatchObject({ rarity: "MAGIC", name: "Vaal Sabatons of the Fox", base: "Vaal Sabatons of the Fox" });
  });

  it("explains PoE1 codes", () => {
    expect(() => parseBuildXml("<PathOfBuilding><Build/></PathOfBuilding>")).toThrow(/Path of Exile 1/);
  });

  it("parses item text with no rarity line", () => {
    expect(parseItemText("9", "Iron Ring\nImplicits: 0\n+5 to Strength").explicits).toEqual(["+5 to Strength"]);
  });
});

describe("share links", () => {
  it.each([
    ["https://pobb.in/AbC_12-x", "https://pobb.in/pob/AbC_12-x"],
    ["https://pobb.in/AbC_12-x/", "https://pobb.in/pob/AbC_12-x"],
    ["https://pob.codes/b/Xy9z?foo=1", "https://api.pob.codes/Xy9z/raw"],
    ["https://poe.ninja/poe2/pob/1a2b", "https://poe.ninja/poe2/pob/raw/1a2b"],
    ["https://poe2db.tw/pob/abc", "https://poe2db.tw/pob/abc/raw"],
  ])("%s", (link, raw) => {
    expect(resolveBuildLink(link)?.rawUrl).toBe(raw);
  });

  it("refuses other hosts", () => {
    expect(resolveBuildLink("https://evil.example/pobb.in/abc")).toBeNull();
    expect(resolveBuildLink("https://pobb.in.evil.example/abc")).toBeNull();
  });
});

describe("build proxy", () => {
  const fakeFetch = (status: number, body: string) =>
    (async () => new Response(body, { status })) as unknown as typeof fetch;

  it("returns the code from the site", async () => {
    const res = await fetchBuildCode("https://pobb.in/abc", fakeFetch(200, "eNqrVkrLz1eyUkrKSS1W0lFKSixWsqqGAA\n"));
    expect(res.status).toBe(200);
    expect(res.body).toBe("eNqrVkrLz1eyUkrKSS1W0lFKSixWsqqGAA");
  });

  it("refuses unsupported links without fetching", async () => {
    const res = await fetchBuildCode("https://example.com/x", () => {
      throw new Error("must not fetch");
    });
    expect(res.status).toBe(400);
  });

  it("reports missing builds and HTML pages", async () => {
    expect((await fetchBuildCode("https://pobb.in/abc", fakeFetch(404, ""))).status).toBe(404);
    expect((await fetchBuildCode("https://pobb.in/abc", fakeFetch(200, "<html>"))).status).toBe(502);
  });
});
