// Curated PoB2 stats for the summary card. Names are PoB's PlayerStat "stat" values.

export interface StatDef {
  stat: string;
  label: string;
  format?: "int" | "pct" | "dec" | "speed";
}

export const OFFENCE: StatDef[] = [
  { stat: "FullDPS", label: "Full DPS" },
  { stat: "CombinedDPS", label: "Combined DPS" },
  { stat: "TotalDPS", label: "Hit DPS" },
  { stat: "TotalDotDPS", label: "DoT DPS" },
  { stat: "AverageHit", label: "Average hit" },
  { stat: "Speed", label: "Attacks/casts per sec", format: "dec" },
  { stat: "CritChance", label: "Crit chance", format: "pct" },
];

export const DEFENCE: StatDef[] = [
  { stat: "Life", label: "Life" },
  { stat: "EnergyShield", label: "Energy shield" },
  { stat: "Mana", label: "Mana" },
  { stat: "Spirit", label: "Spirit" },
  { stat: "TotalEHP", label: "Effective HP" },
  { stat: "Armour", label: "Armour" },
  { stat: "Evasion", label: "Evasion" },
  { stat: "BlockChance", label: "Block", format: "pct" },
  { stat: "EffectiveMovementSpeedMod", label: "Movement speed", format: "speed" },
];

export const RESISTS: StatDef[] = [
  { stat: "FireResist", label: "Fire", format: "pct" },
  { stat: "ColdResist", label: "Cold", format: "pct" },
  { stat: "LightningResist", label: "Lightning", format: "pct" },
  { stat: "ChaosResist", label: "Chaos", format: "pct" },
];

export const ATTRIBUTES: StatDef[] = [
  { stat: "Str", label: "Str" },
  { stat: "Dex", label: "Dex" },
  { stat: "Int", label: "Int" },
];

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

export function formatStat(value: number, format: StatDef["format"] = "int"): string {
  switch (format) {
    case "pct":
      return `${whole.format(value)}%`;
    case "dec":
      return value.toFixed(2);
    case "speed":
      return `${value >= 1 ? "+" : ""}${whole.format((value - 1) * 100)}%`;
    default:
      return Math.abs(value) >= 100_000 ? compact.format(value) : whole.format(value);
  }
}

/** Picks the first non-zero DPS stat for the headline number. */
export function headlineDps(stats: Record<string, number>): { label: string; value: number } | null {
  for (const def of OFFENCE.slice(0, 4)) {
    const v = stats[def.stat];
    if (v && v > 0) return { label: def.label, value: v };
  }
  return null;
}
