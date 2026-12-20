import craftJson from "../public/data/craft.json?raw";
import { describe, expect, it } from "vitest";
import { baseTags, canRoll, tiersFor, type CraftData } from "../src/lib/craft/data";
import { buildGuide } from "../src/lib/craft/guide";
import {
  contributionOf, deficits, emptyContribution, equippedItems, manualProfile, profileFromBuild, reviewSlots, type Profile,
} from "../src/lib/craft/profile";
import { parseBuildXml } from "../src/lib/pob/parse";
import xml from "./fixtures/witch.xml?raw";

const data: CraftData = JSON.parse(craftJson);

const capped = (): Profile => {
  const p = manualProfile();
  p.res.fire.total = 75;
  p.res.cold.total = 75;
  p.res.lightning.total = 75;
  p.res.chaos.total = 0;
  p.level = 90;
  p.playstyle = "attack";
  return p;
};

describe("crafting data (PoE2 1.0)", () => {
  it("has the 1.0 tiers with their item levels", () => {
    const fire = tiersFor(data, "fireRes", baseTags("Gloves", "str_armour"));
    expect(fire[0]).toMatchObject({ tier: 1, min: 41, max: 45 });
    expect(fire[0].mod.level).toBe(82);
    // 1.0 patch notes: body armour life T1 is now +225-250.
    const life = tiersFor(data, "life", baseTags("Body Armour", "str_armour"));
    expect(life[0]).toMatchObject({ min: 225, max: 250 });
  });

  it("only lists mods that can roll on the base", () => {
    expect(tiersFor(data, "str", baseTags("Gloves", "int_armour"))).toEqual([]);
    expect(tiersFor(data, "str", baseTags("Gloves", "str_armour")).length).toBeGreaterThan(0);
    expect(tiersFor(data, "allRes", baseTags("Gloves", "str_armour"))).toEqual([]);
    expect(tiersFor(data, "moveSpeed", baseTags("Boots", "dex_armour"))[0].max).toBe(35);
    const es = data.mods.find((m) => m.family === "es" && m.group === "EnergyShield")!;
    expect(canRoll(es, baseTags("Ring", null))).toBe(false);
    expect(canRoll(es, baseTags("Amulet", null))).toBe(true);
  });
});

describe("character profile", () => {
  it("sums what item mods give", () => {
    const c = contributionOf([
      "+12% to all Elemental Resistances",
      "+20% to Fire and Cold Resistances",
      "+30% to Lightning Resistance",
      "-10% to Chaos Resistance",
      "+8 to all Attributes",
      "+15 to Strength and Intelligence",
      "+90 to maximum Life",
      "30% increased Movement Speed",
    ]);
    expect(c).toMatchObject({ fire: 32, cold: 32, lightning: 42, chaos: -10, str: 23, dex: 8, int: 23, life: 90, moveSpeed: 30 });
  });

  it("reads resistances, attributes and pool from a PoB build", () => {
    const build = parseBuildXml(xml);
    const p = profileFromBuild(data, build, "Essence Drain");
    expect(p.res.fire).toEqual({ total: 75, target: 75 });
    expect(p.res.chaos).toEqual({ total: -12, target: 0 });
    expect(p.pool).toBe("life");
    expect(deficits(p).res.chaos).toBe(12);
  });

  it("uses the over-cap margin PoB exports", () => {
    const build = parseBuildXml(xml);
    build.stats.FireResistOverCap = 30;
    build.stats.ReqStr = 120;
    const p = profileFromBuild(data, build);
    expect(p.res.fire).toEqual({ total: 105, target: 75 });
    expect(deficits(p).attr.str).toBe(40);
  });

  it("rates slots worst first and leaves uniques out", () => {
    const build = parseBuildXml(xml);
    const p = profileFromBuild(data, build);
    const reviews = reviewSlots(data, p, equippedItems(build));
    expect(reviews[0].notes).toContain("Empty slot");
    expect(reviews.at(-1)?.pobSlot).toBe("Helmet");
    const boots = reviews.find((r) => r.pobSlot === "Boots")!;
    expect(boots.notes).toContain("No movement speed");
  });
});

describe("craft guide", () => {
  it("asks the new item to give back what the replaced one gave", () => {
    const p = capped();
    const replacing = { ...emptyContribution(), fire: 40 };
    const g = buildGuide(data, { slot: "Gloves", profile: p, replacing });
    const fire = g.suffixes.find((t) => t.family === "fireRes")!;
    expect(fire.priority).toBe("must");
    expect(fire.need).toBe(40);
    expect(fire.enough?.tier).toBe(1); // only T1 (41-45) guarantees 40
    // Without that item to replace, fire is no longer a must.
    const fresh = buildGuide(data, { slot: "Gloves", profile: p });
    expect(fresh.suffixes.find((t) => t.family === "fireRes")?.priority).not.toBe("must");
  });

  it("does not ask for resistance the build has spare", () => {
    const p = capped();
    p.res.fire.total = 120;
    const g = buildGuide(data, { slot: "Gloves", profile: p, replacing: { ...emptyContribution(), fire: 40 } });
    expect(g.suffixes.find((t) => t.family === "fireRes")?.priority).not.toBe("must");
  });

  it("picks the lowest tier that is enough", () => {
    const p = capped();
    p.res.cold.total = 63; // 12% short
    const g = buildGuide(data, { slot: "Helmet", profile: p });
    const cold = g.suffixes.find((t) => t.family === "coldRes")!;
    expect(cold.need).toBe(12);
    expect(cold.enough?.min).toBeGreaterThanOrEqual(12);
    expect(cold.enough?.tier).toBeGreaterThan(3);
    expect(g.itemLevel.enough).toBeLessThan(g.itemLevel.best);
  });

  it("moves what one item cannot hold to leftovers", () => {
    const p = capped();
    p.res.fire.total = 15; // 60% short: more than a T1 roll
    const g = buildGuide(data, { slot: "Gloves", profile: p });
    expect(g.leftovers.join(" ")).toMatch(/15% fire resistance is still missing/);
    expect(g.suffixes.length).toBeLessThanOrEqual(3);
    expect(g.prefixes.length).toBeLessThanOrEqual(3);
  });

  it("covers several elements with all resistances on jewellery", () => {
    const p = capped();
    p.res.fire.total = 60;
    p.res.cold.total = 60;
    p.res.lightning.total = 65;
    const g = buildGuide(data, { slot: "Ring", profile: p });
    expect(g.suffixes[0].family).toBe("allRes");
  });

  it("puts attributes where they can roll", () => {
    const p = capped();
    p.defence = "int_armour";
    p.attr.str = { have: 50, req: 80 };
    const gloves = buildGuide(data, { slot: "Gloves", profile: p });
    expect(gloves.leftovers.join(" ")).toMatch(/strength needed, but it cannot roll/);
    const ring = buildGuide(data, { slot: "Ring", profile: p });
    expect(ring.suffixes.some((t) => t.family === "str" && t.priority === "must")).toBe(true);
  });

  it("follows the build's pool and the slot's basics", () => {
    const p = capped();
    const boots = buildGuide(data, { slot: "Boots", profile: p });
    expect(boots.prefixes[0].family).toBe("moveSpeed");
    expect(boots.prefixes[1].family).toBe("life");

    p.pool = "es";
    p.defence = "int_armour";
    const helmet = buildGuide(data, { slot: "Helmet", profile: p });
    expect(helmet.prefixes.map((t) => t.family)).toEqual(expect.arrayContaining(["esPct", "es"]));
    expect(helmet.prefixes.some((t) => t.family === "life")).toBe(false);
    expect(helmet.bases[0].base.tag).toBe("int_armour");
  });

  it("suggests a regular essence for a must-have mod and gives currency steps", () => {
    const p = capped();
    const g = buildGuide(data, { slot: "Body Armour", profile: p });
    expect(g.essence?.essence.name).toMatch(/Essence of the Body/);
    expect(g.essence?.essence.name).not.toMatch(/Perfect/);
    const text = g.steps.map((s) => `${s.title} ${s.detail}`).join(" ");
    expect(text).toMatch(/Exalted Orb/);
    expect(text).toMatch(/Omen of Dextral Exaltation/);
    expect(text).toMatch(/Chaos Orb/);
    const boots = buildGuide(data, { slot: "Boots", profile: p });
    expect(boots.essence?.essence.name ?? "").not.toMatch(/Hysteria/);
  });

  it("recommends a wearable base for a levelling character", () => {
    const p = capped();
    p.level = 30;
    const g = buildGuide(data, { slot: "Gloves", profile: p });
    expect(g.bases.at(-1)!.base.level).toBeLessThanOrEqual(30);
  });
});
