// Reads the XML saved by Path of Building PoE2 (root element <PathOfBuilding2>).
// Element and attribute names follow PoB2's Save() functions (Build.lua,
// SkillsTab.lua, ItemsTab.lua, TreeTab.lua, PassiveSpec.lua).

import { BuildDecodeError } from "./decode";

export interface Gem {
  name: string;
  level: number;
  quality: number;
  enabled: boolean;
  support: boolean;
}

export interface SkillGroup {
  label: string;
  slot: string;
  enabled: boolean;
  gems: Gem[];
  /** 1-based index of the main active skill in the group, as PoB stores it. */
  mainActiveSkill: number;
}

export interface SkillSet {
  id: string;
  title: string;
  groups: SkillGroup[];
}

export interface TreeSpec {
  title: string;
  treeVersion: string;
  nodes: number[];
  /** Nodes allocated only for weapon set 1 / 2 (PoE2 weapon swap points). */
  weaponSets: Record<number, number[]>;
}

export interface Item {
  id: string;
  rarity: string;
  name: string;
  base: string;
  implicits: string[];
  explicits: string[];
}

export interface ItemSet {
  id: string;
  title: string;
  slots: { slot: string; itemId: string }[];
}

export interface Build {
  className: string;
  ascendancy: string;
  level: number;
  /** PoB's computed stats (PlayerStat), keyed by stat name. */
  stats: Record<string, number>;
  fullDps: { skill: string; dps: number }[];
  mainSocketGroup: number;
  skillSets: SkillSet[];
  activeSkillSetId: string;
  specs: TreeSpec[];
  activeSpec: number;
  items: Record<string, Item>;
  itemSets: ItemSet[];
  activeItemSetId: string;
  notes: string;
}

const children = (el: Element | null | undefined, tag: string): Element[] =>
  el ? Array.from(el.children).filter((c) => c.tagName === tag) : [];
const child = (el: Element | null | undefined, tag: string) => children(el, tag)[0];
const attr = (el: Element | null | undefined, name: string, fallback = "") => el?.getAttribute(name) ?? fallback;
const num = (v: string | null | undefined, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const ids = (list: string) => (list.match(/\d+/g) ?? []).map(Number);

function parseGem(el: Element): Gem {
  const gemId = attr(el, "gemId");
  const skillId = attr(el, "skillId");
  const name = attr(el, "nameSpec") || skillId || gemId.split("/").pop() || "Unknown gem";
  return {
    name,
    level: num(attr(el, "level"), 1),
    quality: num(attr(el, "quality")),
    enabled: attr(el, "enabled", "true") !== "false",
    support: /support/i.test(gemId) || /^support/i.test(skillId),
  };
}

/** Item text lines carry PoB metadata prefixes like "{crafted}{range:0.5}". */
const cleanModLine = (line: string) => line.replace(/^(\{[^}]*\})+/, "").trim();

const ITEM_META = /^(Unique ID|Item Level|Quality|Sockets|LevelReq|Rune|Prefix|Suffix|Selected Variant|Variant|Has Alt Variant|Catalyst|Talisman Tier|Radius|Limited to|League|Requires|Armour|Evasion|Energy Shield|Ward|Spirit|Corrupted|Mirrored|Item Class)\b.*:|^(Corrupted|Mirrored|Unidentified|Shaper Item|Elder Item)$/i;

export function parseItemText(id: string, raw: string): Item {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let i = 0;
  let rarity = "NORMAL";
  if (/^Rarity:/i.test(lines[0] ?? "")) {
    rarity = lines[0].split(":")[1].trim().toUpperCase();
    i = 1;
  }
  // Rare and unique items have a name line then a base line; normal/magic only one.
  const hasName = rarity === "RARE" || rarity === "UNIQUE" || rarity === "RELIC";
  const name = lines[i] ?? "Unknown item";
  const base = hasName ? (lines[i + 1] ?? "") : name;
  i += hasName ? 2 : 1;

  const implicits: string[] = [];
  const explicits: string[] = [];
  let implicitCount = -1;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const m = /^Implicits:\s*(\d+)/i.exec(line);
    if (m) {
      implicitCount = Number(m[1]);
      for (let k = 0; k < implicitCount && i + 1 < lines.length; k++) implicits.push(cleanModLine(lines[++i]));
      continue;
    }
    if (implicitCount < 0) continue; // still in the header block
    if (ITEM_META.test(line)) continue;
    explicits.push(cleanModLine(line));
  }
  return { id, rarity, name, base, implicits, explicits };
}

export function parseBuildXml(xml: string): Build {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName("parsererror").length > 0) {
    throw new BuildDecodeError("The build data could not be read.");
  }
  if (root.tagName === "PathOfBuilding") {
    throw new BuildDecodeError(
      "This is a Path of Exile 1 build. This site reads Path of Building for PoE2 (PathOfBuilding-PoE2) codes.",
    );
  }
  if (root.tagName !== "PathOfBuilding2") {
    throw new BuildDecodeError("This is not a Path of Building build.");
  }

  const buildEl = child(root, "Build");
  const stats: Record<string, number> = {};
  for (const s of children(buildEl, "PlayerStat")) {
    const v = Number(attr(s, "value"));
    if (Number.isFinite(v)) stats[attr(s, "stat")] = v;
  }
  const fullDps = children(buildEl, "FullDPSSkill").map((s) => ({
    skill: attr(s, "stat"),
    dps: num(attr(s, "value")),
  }));

  const skillsEl = child(root, "Skills");
  const groupsOf = (parent: Element): SkillGroup[] =>
    children(parent, "Skill")
      .filter((s) => attr(s, "removed") !== "true")
      .map((s) => ({
        label: attr(s, "label"),
        slot: attr(s, "slot"),
        enabled: attr(s, "enabled", "true") !== "false",
        mainActiveSkill: num(attr(s, "mainActiveSkill"), 1),
        gems: children(s, "Gem").map(parseGem),
      }));
  let skillSets: SkillSet[] = children(skillsEl, "SkillSet").map((set) => ({
    id: attr(set, "id"),
    title: attr(set, "title"),
    groups: groupsOf(set),
  }));
  if (skillSets.length === 0 && skillsEl) skillSets = [{ id: "1", title: "", groups: groupsOf(skillsEl) }];

  const treeEl = child(root, "Tree");
  const specs: TreeSpec[] = children(treeEl, "Spec").map((spec) => {
    const weaponSets: Record<number, number[]> = {};
    for (const c of Array.from(spec.children)) {
      const m = /^WeaponSet(\d)$/.exec(c.tagName);
      if (m) weaponSets[Number(m[1])] = ids(attr(c, "nodes"));
    }
    return {
      title: attr(spec, "title"),
      treeVersion: attr(spec, "treeVersion"),
      nodes: ids(attr(spec, "nodes")),
      weaponSets,
    };
  });

  const itemsEl = child(root, "Items");
  const items: Record<string, Item> = {};
  for (const it of children(itemsEl, "Item")) {
    // Item text is the element's own text, before any <ModRange> children.
    const raw = Array.from(it.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent ?? "")
      .join("");
    const id = attr(it, "id");
    items[id] = parseItemText(id, raw);
  }
  const itemSets: ItemSet[] = children(itemsEl, "ItemSet").map((set) => ({
    id: attr(set, "id"),
    title: attr(set, "title"),
    slots: children(set, "Slot")
      .map((s) => ({ slot: attr(s, "name"), itemId: attr(s, "itemId") }))
      .filter((s) => s.itemId !== "0" && items[s.itemId]),
  }));

  return {
    className: attr(buildEl, "className"),
    ascendancy: attr(buildEl, "ascendClassName"),
    level: num(attr(buildEl, "level"), 1),
    stats,
    fullDps,
    mainSocketGroup: num(attr(buildEl, "mainSocketGroup"), 1),
    skillSets,
    activeSkillSetId: attr(skillsEl, "activeSkillSet", skillSets[0]?.id ?? ""),
    specs,
    activeSpec: Math.max(0, num(attr(treeEl, "activeSpec"), 1) - 1),
    items,
    itemSets,
    activeItemSetId: attr(itemsEl, "activeItemSet", itemSets[0]?.id ?? ""),
    notes: (child(root, "Notes")?.textContent ?? "").trim(),
  };
}

/** Name of the main skill: the main active gem of the main socket group. */
export function mainSkillName(build: Build): string | undefined {
  const set = build.skillSets.find((s) => s.id === build.activeSkillSetId) ?? build.skillSets[0];
  const group = set?.groups[build.mainSocketGroup - 1];
  if (!group) return undefined;
  const actives = group.gems.filter((g) => !g.support && g.enabled);
  return (actives[group.mainActiveSkill - 1] ?? actives[0])?.name;
}
