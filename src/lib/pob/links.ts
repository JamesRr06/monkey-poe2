// Build-sharing sites supported for import. Patterns mirror Path of Building PoE2
// (src/Modules/BuildSiteTools.lua) so a link that works in PoB works here.
// Shared by the browser and the /api/build function, which only fetches these hosts.

export interface BuildSite {
  id: string;
  label: string;
  /** Extracts the build id from a pasted link. */
  match: RegExp;
  /** URL that returns the raw build code. */
  rawUrl: (id: string) => string;
}

export const BUILD_SITES: BuildSite[] = [
  {
    id: "pobbin",
    label: "pobb.in",
    match: /^https?:\/\/(?:www\.)?pobb\.in\/(?:pob\/)?([\w-]+)\/?(?:[?#].*)?$/i,
    rawUrl: (id) => `https://pobb.in/pob/${id}`,
  },
  {
    id: "pobcodes",
    label: "pob.codes",
    match: /^https?:\/\/(?:www\.)?pob\.codes\/b\/([\w-]+)\/?(?:[?#].*)?$/i,
    rawUrl: (id) => `https://api.pob.codes/${id}/raw`,
  },
  {
    id: "poeninja",
    label: "poe.ninja",
    match: /^https?:\/\/(?:www\.)?poe\.ninja\/poe2\/pob\/(?:raw\/)?([\w-]+)\/?(?:[?#].*)?$/i,
    rawUrl: (id) => `https://poe.ninja/poe2/pob/raw/${id}`,
  },
  {
    id: "poe2db",
    label: "poe2db.tw",
    match: /^https?:\/\/(?:www\.)?poe2db\.tw\/pob\/([\w-]+)(?:\/raw)?\/?(?:[?#].*)?$/i,
    rawUrl: (id) => `https://poe2db.tw/pob/${id}/raw`,
  },
];

export interface ResolvedLink {
  site: BuildSite;
  id: string;
  rawUrl: string;
}

/** Returns the site and raw-code URL for a supported link, or null. */
export function resolveBuildLink(input: string): ResolvedLink | null {
  const text = input.trim();
  for (const site of BUILD_SITES) {
    const m = site.match.exec(text);
    if (m) return { site, id: m[1], rawUrl: site.rawUrl(m[1]) };
  }
  return null;
}

export function looksLikeUrl(input: string): boolean {
  return /^https?:\/\//i.test(input.trim());
}

export const SUPPORTED_SITE_LABELS = BUILD_SITES.map((s) => s.label);
