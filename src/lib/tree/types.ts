// Shape of public/data/tree.json, produced by scripts/build-tree.mjs.

export const NodeKind = {
  Normal: 0,
  Notable: 1,
  Keystone: 2,
  Jewel: 3,
  ClassStart: 4,
  AscendancyStart: 5,
  Attribute: 6,
} as const;
export type NodeKind = (typeof NodeKind)[keyof typeof NodeKind];

export interface TreeNode {
  x: number;
  y: number;
  /** kind, see NodeKind */
  k: NodeKind;
  /** name */
  n: string;
  /** stat lines */
  s?: string[];
  /** ascendancy id, e.g. "Witch2" */
  a?: string;
  /** class start indexes (into classes[]) */
  c?: number[];
}

/** [from, to] for a straight link, [from, to, cx, cy] for an arc around (cx, cy). */
export type TreeEdge = [number, number] | [number, number, number, number];

export interface TreeClass {
  name: string;
  index: number;
  ascendancies: { id: string; name: string }[];
}

export interface TreeData {
  source: string;
  version: string;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  classes: TreeClass[];
  nodes: Record<string, TreeNode>;
  edges: TreeEdge[];
}

let cache: Promise<TreeData> | null = null;

export function loadTree(): Promise<TreeData> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/tree.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not load the passive tree (HTTP ${r.status})`);
    return r.json() as Promise<TreeData>;
  });
  return cache;
}

/** Finds the ascendancy id ("Witch2") for an ascendancy display name ("Blood Mage"). */
export function findAscendancyId(tree: TreeData, ascendancyName: string | undefined): string | undefined {
  if (!ascendancyName) return undefined;
  const wanted = ascendancyName.toLowerCase();
  for (const c of tree.classes) {
    for (const a of c.ascendancies) if (a.name.toLowerCase() === wanted) return a.id;
  }
  return undefined;
}
