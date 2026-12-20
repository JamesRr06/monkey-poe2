import { BuildDecodeError, decodeBuildCode } from "./decode";
import { looksLikeUrl, resolveBuildLink, SUPPORTED_SITE_LABELS } from "./links";
import { parseBuildXml, type Build } from "./parse";

/** Fetches the raw code for a share link through our own /api/build endpoint (the sites don't allow CORS). */
export async function fetchCodeForLink(link: string): Promise<string> {
  const res = await fetch(`/api/build?url=${encodeURIComponent(link.trim())}`);
  const body = await res.text();
  if (!res.ok) throw new BuildDecodeError(body || `Could not download the build (HTTP ${res.status}).`);
  return body;
}

/** Accepts a raw PoB code, pasted XML or a supported share link. */
export async function loadBuild(input: string): Promise<Build> {
  const text = input.trim();
  let code = text;
  if (looksLikeUrl(text)) {
    if (!resolveBuildLink(text)) {
      throw new BuildDecodeError(`Unsupported link. Paste a raw code or a link from ${SUPPORTED_SITE_LABELS.join(", ")}.`);
    }
    code = await fetchCodeForLink(text);
  }
  return parseBuildXml(await decodeBuildCode(code));
}
