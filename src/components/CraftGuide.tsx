import { useEffect, useMemo, useState } from "react";
import { mainSkillName, type Build } from "../lib/pob/parse";
import { DEFENCE_TYPES, loadCraftData, type CraftData, type DefenceTag } from "../lib/craft/data";
import { buildGuide, FAMILY_LABEL, type Target } from "../lib/craft/guide";
import {
  ATTRS, deficits, GEAR_SLOTS, ELEMENTS, emptyContribution, equippedItems, manualProfile, profileFromBuild, reviewSlots,
  type Playstyle, type Pool, type Profile,
} from "../lib/craft/profile";

const EL_LABEL = { fire: "Fire", cold: "Cold", lightning: "Lightning", chaos: "Chaos" } as const;
const ATTR_LABEL = { str: "Str", dex: "Dex", int: "Int" } as const;

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      />
    </label>
  );
}

function TargetCard({ t }: { t: Target }) {
  const enoughBelowTop = t.enough && t.enough.tier > t.tiers.length;
  return (
    <li className={`target prio-${t.priority}`}>
      <div className="target-head">
        <strong>{FAMILY_LABEL[t.family]}</strong>
        <span className={`tag prio ${t.priority}`}>{t.priority === "must" ? "Must have" : t.priority === "good" ? "Good" : "Optional"}</span>
      </div>
      <p className="muted small">{t.reason}{t.need ? ` · this item needs ${t.need}` : ""}</p>
      <table className="tiers">
        <tbody>
          {t.tiers.map((tier) => (
            <tr key={tier.mod.id} className={t.enough?.tier === tier.tier ? "enough" : ""}>
              <td>T{tier.tier}</td>
              <td>{tier.mod.text}</td>
              <td className="muted">ilvl {tier.mod.level}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {enoughBelowTop && t.enough && (
        <p className="small enough-note">
          Enough for you: T{t.enough.tier} or better ({t.enough.mod.text}, item level {t.enough.mod.level}).
        </p>
      )}
    </li>
  );
}

export function CraftGuide({ build }: { build: Build | null }) {
  const [data, setData] = useState<CraftData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pobSlot, setPobSlot] = useState<string>("");
  const [replace, setReplace] = useState(true);

  useEffect(() => {
    loadCraftData().then(setData, (e: Error) => setError(e.message));
  }, []);

  const items = useMemo(() => (build ? equippedItems(build) : []), [build]);

  // Re-read the character whenever a new build (or the data) arrives.
  useEffect(() => {
    if (!data) return;
    setProfile(build ? profileFromBuild(data, build, mainSkillName(build)) : manualProfile());
  }, [data, build]);

  const reviews = useMemo(() => (data && profile && build ? reviewSlots(data, profile, items) : []), [data, profile, build, items]);

  // Start on the weakest slot.
  useEffect(() => {
    if (reviews.length && !reviews.some((r) => r.pobSlot === pobSlot)) setPobSlot(reviews[0].pobSlot);
    else if (!build && !pobSlot) setPobSlot("Gloves");
  }, [reviews, build, pobSlot]);

  const current = items.find((e) => e.pobSlot === pobSlot);
  const slot = GEAR_SLOTS.find((s) => s.pobSlot === pobSlot)?.slot;

  const guide = useMemo(() => {
    if (!data || !profile || !slot) return null;
    return buildGuide(data, { slot, profile, replacing: replace && current ? current.contribution : emptyContribution() });
  }, [data, profile, slot, replace, current]);

  if (error) return <section className="card"><h2>Crafting guide</h2><p className="error">{error}</p></section>;
  if (!data || !profile) return <section className="card"><h2>Crafting guide</h2><p className="muted">Loading crafting data…</p></section>;

  const def = deficits(profile);
  const update = (fn: (p: Profile) => void) => {
    const next = structuredClone(profile);
    fn(next);
    setProfile(next);
  };
  const weakest = reviews.filter((r) => Number.isFinite(r.score)).slice(0, 3);

  return (
    <section className="card craft">
      <h2>Crafting guide</h2>
      <p className="muted small">
        {build
          ? "Built from this character: it fills your missing resistances and attributes and keeps what the replaced item gave you."
          : "No build loaded: enter your numbers below, or load a build above to fill them in."}
      </p>

      <div className="needs">
        {ELEMENTS.map((el) => {
          const r = profile.res[el];
          const short = def.res[el];
          return (
            <div key={el} className={`need ${short > 0 ? "short" : "ok"}`}>
              <span className={`res-${el}`}>{EL_LABEL[el]}</span>
              <strong>{r.total}%</strong>
              <small>{short > 0 ? `${short}% short of ${r.target}%` : r.total > r.target ? `+${r.total - r.target}% spare` : "capped"}</small>
            </div>
          );
        })}
        {ATTRS.filter((a) => profile.attr[a].req > 0 || !build).map((a) => {
          const at = profile.attr[a];
          const short = def.attr[a];
          return (
            <div key={a} className={`need ${short > 0 ? "short" : "ok"}`}>
              <span>{ATTR_LABEL[a]}</span>
              <strong>{at.have}</strong>
              <small>{short > 0 ? `${short} short (needs ${at.req})` : at.req ? `needs ${at.req}` : "no requirement"}</small>
            </div>
          );
        })}
      </div>

      <details className="adjust" open={!build}>
        <summary>Adjust the numbers</summary>
        <div className="adjust-grid">
          {ELEMENTS.map((el) => (
            <div key={el} className="adjust-pair">
              <NumberField label={`${EL_LABEL[el]} res`} value={profile.res[el].total} onChange={(v) => update((p) => { p.res[el].total = v; })} />
              <NumberField label="target" value={profile.res[el].target} onChange={(v) => update((p) => { p.res[el].target = v; })} />
            </div>
          ))}
          {ATTRS.map((a) => (
            <div key={a} className="adjust-pair">
              <NumberField label={ATTR_LABEL[a]} value={profile.attr[a].have} onChange={(v) => update((p) => { p.attr[a].have = v; })} />
              <NumberField label="required" value={profile.attr[a].req} onChange={(v) => update((p) => { p.attr[a].req = v; })} />
            </div>
          ))}
          <NumberField label="Character level" value={profile.level} onChange={(v) => update((p) => { p.level = v; })} />
        </div>
        <p className="muted small">Resistances are your totals before the cap (Path of Building adds the over-cap part).</p>
      </details>

      {weakest.length > 0 && (
        <div className="weakest">
          <h3>Weakest slots for this character</h3>
          <div className="weak-list">
            {weakest.map((r) => (
              <button key={r.pobSlot} type="button" className={r.pobSlot === pobSlot ? "selected" : ""} onClick={() => setPobSlot(r.pobSlot)}>
                <strong>{r.pobSlot}</strong>
                {r.item && <span className="small muted">{r.item.name}</span>}
                <span className="small">{r.notes.join(" · ") || "Decent rolls"}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="craft-controls">
        <label>
          <span>Slot to craft</span>
          <select value={pobSlot} onChange={(e) => setPobSlot(e.target.value)}>
            {GEAR_SLOTS.map((s) => (
              <option key={s.pobSlot} value={s.pobSlot}>{s.pobSlot}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Defence type</span>
          <select value={profile.defence} onChange={(e) => update((p) => { p.defence = e.target.value as DefenceTag; })}>
            {DEFENCE_TYPES.map((d) => <option key={d.tag} value={d.tag}>{d.label}</option>)}
          </select>
        </label>
        <label>
          <span>Health pool</span>
          <select value={profile.pool} onChange={(e) => update((p) => { p.pool = e.target.value as Pool; })}>
            <option value="life">Life</option>
            <option value="es">Energy shield</option>
            <option value="hybrid">Life + energy shield</option>
          </select>
        </label>
        <label>
          <span>Damage</span>
          <select value={profile.playstyle} onChange={(e) => update((p) => { p.playstyle = e.target.value as Playstyle; })}>
            <option value="attack">Attacks</option>
            <option value="spell">Spells</option>
            <option value="minion">Minions</option>
          </select>
        </label>
      </div>

      {current && (
        <label className="check">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          <span>
            Replacing <strong>{current.item.name}</strong>: count what it gives today
            {(() => {
              const c = current.contribution;
              const bits = [
                ...ELEMENTS.filter((el) => c[el]).map((el) => `${c[el]}% ${el}`),
                ...ATTRS.filter((a) => c[a]).map((a) => `${c[a]} ${ATTR_LABEL[a]}`),
                c.life ? `${c.life} life` : "",
              ].filter(Boolean);
              return bits.length ? ` (${bits.join(", ")})` : "";
            })()}
          </span>
        </label>
      )}

      {guide && (
        <div className="guide">
          <div className="bases">
            {guide.bases.map(({ base, note }) => (
              <div key={base.name} className="base">
                <span className="muted small">{note}</span>
                <strong>{base.name}</strong>
                <span className="small muted">
                  Level {base.level}
                  {[base.str && `${base.str} Str`, base.dex && `${base.dex} Dex`, base.int && `${base.int} Int`].filter(Boolean).map((r) => ` · ${r}`)}
                  {base.armour ? ` · ${base.armour} armour` : ""}
                  {base.evasion ? ` · ${base.evasion} evasion` : ""}
                  {base.es ? ` · ${base.es} energy shield` : ""}
                </span>
                {base.implicit && <span className="small">{base.implicit.replace(/\n/g, " · ")}</span>}
              </div>
            ))}
            {guide.bases.length === 0 && <p className="muted">No base found for this slot and defence type.</p>}
          </div>

          <p className="ilvl">
            Item level <strong>{guide.itemLevel.enough}+</strong> covers what you need ·{" "}
            <strong>{guide.itemLevel.best}+</strong> for T1 of every must-have mod
          </p>

          <div className="affixes">
            <div>
              <h3>Prefixes (max 3)</h3>
              <ul className="targets">{guide.prefixes.map((t) => <TargetCard key={t.family} t={t} />)}</ul>
            </div>
            <div>
              <h3>Suffixes (max 3)</h3>
              <ul className="targets">{guide.suffixes.map((t) => <TargetCard key={t.family} t={t} />)}</ul>
            </div>
          </div>

          {guide.leftovers.length > 0 && (
            <ul className="leftovers">
              {guide.leftovers.map((l, i) => <li key={i} className="warning">{l}</li>)}
            </ul>
          )}

          <h3>How to craft it</h3>
          <ol className="steps">
            {guide.steps.map((s, i) => (
              <li key={i}>
                <strong>{s.title}</strong>
                <p>{s.detail}</p>
              </li>
            ))}
          </ol>

          {guide.tradeFilters.length > 0 && (
            <details>
              <summary>Rather buy it? Trade site filters</summary>
              <ul className="small">{guide.tradeFilters.map((f, i) => <li key={i}>{f}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      <p className="muted small">
        Tiers and item levels: {data.version}. This guide gives rules of thumb, not odds: mod weights are not public.
      </p>
    </section>
  );
}
