import { useEffect, useMemo, useState } from "react";
import { mainSkillName, type Build } from "../lib/pob/parse";
import { ATTRIBUTES, DEFENCE, formatStat, headlineDps, OFFENCE, RESISTS, type StatDef } from "../lib/pob/stats";
import { findAscendancyId, loadTree, NodeKind, type TreeData } from "../lib/tree/types";
import { PassiveTree } from "./PassiveTree";

function StatList({ defs, stats }: { defs: StatDef[]; stats: Record<string, number> }) {
  const rows = defs.filter((d) => stats[d.stat] !== undefined && stats[d.stat] !== 0);
  if (!rows.length) return null;
  return (
    <dl className="stats">
      {rows.map((d) => (
        <div key={d.stat}>
          <dt>{d.label}</dt>
          <dd>{formatStat(stats[d.stat], d.format)}</dd>
        </div>
      ))}
    </dl>
  );
}

const SLOT_ORDER = [
  "Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap", "Helmet", "Body Armour", "Gloves", "Boots",
  "Amulet", "Ring 1", "Ring 2", "Ring 3", "Belt", "Charm 1", "Charm 2", "Charm 3",
  "Flask 1", "Flask 2",
];
const slotRank = (s: string) => {
  const i = SLOT_ORDER.indexOf(s);
  return i < 0 ? SLOT_ORDER.length : i;
};

export function BuildView({ build }: { build: Build }) {
  const [tree, setTree] = useState<TreeData | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [specIndex, setSpecIndex] = useState(build.activeSpec);

  useEffect(() => {
    loadTree().then(setTree, (e: Error) => setTreeError(e.message));
  }, []);
  useEffect(() => setSpecIndex(build.activeSpec), [build]);

  const spec = build.specs[specIndex] ?? build.specs[0];
  const allocated = useMemo(() => new Set(spec?.nodes ?? []), [spec]);
  const weaponSetOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const [set, list] of Object.entries(spec?.weaponSets ?? {})) for (const id of list) m.set(id, Number(set));
    return m;
  }, [spec]);
  const ascendancyId = tree ? findAscendancyId(tree, build.ascendancy) : undefined;

  const treeFacts = useMemo(() => {
    if (!tree || !spec) return null;
    const known = spec.nodes.filter((id) => tree.nodes[id]);
    const keystones = known.filter((id) => tree.nodes[id].k === NodeKind.Keystone);
    const notables = known.filter((id) => tree.nodes[id].k === NodeKind.Notable && !tree.nodes[id].a);
    const ascNotables = known.filter((id) => tree.nodes[id].a && tree.nodes[id].k === NodeKind.Notable);
    const counted = known.filter(
      (id) => tree.nodes[id].k !== NodeKind.ClassStart && tree.nodes[id].k !== NodeKind.AscendancyStart,
    );
    return {
      missing: spec.nodes.length - known.length,
      points: counted.filter((id) => !tree.nodes[id].a).length,
      ascPoints: counted.filter((id) => tree.nodes[id].a).length,
      keystones,
      notables,
      ascNotables,
    };
  }, [tree, spec]);

  const skillSet = build.skillSets.find((s) => s.id === build.activeSkillSetId) ?? build.skillSets[0];
  const itemSet = build.itemSets.find((s) => s.id === build.activeItemSetId) ?? build.itemSets[0];
  const dps = headlineDps(build.stats);
  const mainSkill = mainSkillName(build);

  return (
    <div className="build">
      <section className="card summary">
        <div className="title-row">
          <div>
            <h2>{build.ascendancy || build.className || "Unknown class"}</h2>
            <p className="muted">
              Level {build.level} {build.className}
              {mainSkill ? <> · <strong>{mainSkill}</strong></> : null}
            </p>
          </div>
          {dps && (
            <div className="headline">
              <span>{formatStat(dps.value)}</span>
              <small>{dps.label}</small>
            </div>
          )}
        </div>
        <div className="stat-grid">
          <div>
            <h3>Offence</h3>
            <StatList defs={OFFENCE} stats={build.stats} />
          </div>
          <div>
            <h3>Defence</h3>
            <StatList defs={DEFENCE} stats={build.stats} />
          </div>
          <div>
            <h3>Resistances</h3>
            <StatList defs={RESISTS} stats={build.stats} />
            <h3>Attributes</h3>
            <StatList defs={ATTRIBUTES} stats={build.stats} />
          </div>
        </div>
        {Object.keys(build.stats).length === 0 && (
          <p className="muted">This code has no computed stats. Open and re-export it in Path of Building to include them.</p>
        )}
        <p className="muted small">Stats are the values Path of Building calculated when the code was exported.</p>
      </section>

      <section className="card">
        <div className="section-head">
          <h2>Passive tree</h2>
          {build.specs.length > 1 && (
            <select value={specIndex} onChange={(e) => setSpecIndex(Number(e.target.value))} aria-label="Tree">
              {build.specs.map((s, i) => (
                <option key={i} value={i}>{s.title || `Tree ${i + 1}`}</option>
              ))}
            </select>
          )}
        </div>
        {treeError && <p className="error">{treeError}</p>}
        {!tree && !treeError && <p className="muted">Loading the passive tree…</p>}
        {tree && spec && treeFacts && (
          <>
            <p className="muted">
              {treeFacts.points} passive points · {treeFacts.ascPoints} ascendancy points · tree data {tree.version}
            </p>
            {treeFacts.missing > 0 && (
              <p className="warning">
                {treeFacts.missing === 1 ? "1 allocated node no longer exists" : `${treeFacts.missing} allocated nodes no longer exist`} in tree {tree.version}.
                This build was probably made for an older patch ({spec.treeVersion.replace("_", ".")}).
              </p>
            )}
            <PassiveTree tree={tree} allocated={allocated} weaponSetOf={weaponSetOf} ascendancyId={ascendancyId} />
            {[
              ["Keystones", treeFacts.keystones],
              ["Ascendancy", treeFacts.ascNotables],
              ["Notables", treeFacts.notables],
            ].map(([label, list]) =>
              (list as number[]).length ? (
                <details key={label as string} open={label !== "Notables"}>
                  <summary>{label as string} ({(list as number[]).length})</summary>
                  <ul className="node-list">
                    {(list as number[]).map((id) => (
                      <li key={id}>
                        <strong>{tree.nodes[id].n}</strong>
                        {tree.nodes[id].s?.map((s, i) => <span key={i}>{s}</span>)}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null,
            )}
          </>
        )}
        {!spec && <p className="muted">This build has no passive tree.</p>}
      </section>

      {skillSet && skillSet.groups.length > 0 && (
        <section className="card">
          <h2>Skills</h2>
          <div className="skills">
            {skillSet.groups
              .filter((g) => g.gems.length > 0)
              .map((g, i) => (
                <div key={i} className={`skill-group${g.enabled ? "" : " disabled"}`}>
                  {(g.label || g.slot) && <div className="muted small">{g.label || g.slot}</div>}
                  <ul>
                    {g.gems.map((gem, j) => (
                      <li key={j} className={`${gem.support ? "support" : "active"}${gem.enabled ? "" : " disabled"}`}>
                        {gem.name}
                        <span className="muted"> {gem.level}{gem.quality ? `/${gem.quality}%` : ""}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </section>
      )}

      {itemSet && itemSet.slots.length > 0 && (
        <section className="card">
          <h2>Gear</h2>
          <div className="items">
            {[...itemSet.slots]
              .sort((a, b) => slotRank(a.slot) - slotRank(b.slot))
              .map(({ slot, itemId }) => {
                const item = build.items[itemId];
                return (
                  <details key={slot} className={`item rarity-${item.rarity.toLowerCase()}`}>
                    <summary>
                      <span className="muted small">{slot}</span>
                      <span className="item-name">{item.name}</span>
                      {item.base !== item.name && <span className="muted small">{item.base}</span>}
                    </summary>
                    {item.implicits.length > 0 && (
                      <ul className="implicits">{item.implicits.map((m, i) => <li key={i}>{m}</li>)}</ul>
                    )}
                    <ul>{item.explicits.map((m, i) => <li key={i}>{m}</li>)}</ul>
                  </details>
                );
              })}
          </div>
        </section>
      )}

      {build.notes && (
        <section className="card">
          <h2>Notes</h2>
          <pre className="notes">{build.notes.replace(/\^(x[0-9A-Fa-f]{6}|\d)/g, "")}</pre>
        </section>
      )}
    </div>
  );
}
