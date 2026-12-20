// Downloads the raw PoB code behind a share link. Used by the Cloudflare Pages
// Function (functions/api/build.ts) in production and by the Vite dev server.
// Only hosts listed in BUILD_SITES can be reached, so this is not an open proxy.

import { resolveBuildLink, SUPPORTED_SITE_LABELS } from "../lib/pob/links.ts";

const MAX_BYTES = 2_000_000;

export interface ProxyResult {
  status: number;
  body: string;
  headers: Record<string, string>;
}

const reply = (body: string, status = 200, extra: Record<string, string> = {}): ProxyResult => ({
  status,
  body,
  headers: { "content-type": "text/plain; charset=utf-8", ...extra },
});

export async function fetchBuildCode(link: string, fetchImpl: typeof fetch = fetch): Promise<ProxyResult> {
  const resolved = resolveBuildLink(link);
  if (!resolved) return reply(`Unsupported link. Supported sites: ${SUPPORTED_SITE_LABELS.join(", ")}.`, 400);

  let upstream: Response;
  try {
    upstream = await fetchImpl(resolved.rawUrl, {
      headers: { "user-agent": "monkey-poe2 build viewer (fan-made, non-commercial)" },
    });
  } catch {
    return reply(`Could not reach ${resolved.site.label}. Try again, or paste the raw code instead.`, 502);
  }
  if (upstream.status === 404) return reply(`This build was not found on ${resolved.site.label}.`, 404);
  if (!upstream.ok) return reply(`${resolved.site.label} answered with an error (HTTP ${upstream.status}).`, 502);

  const body = (await upstream.text()).trim();
  if (body.length > MAX_BYTES) return reply("This build is too large.", 413);
  if (!/^[A-Za-z0-9+/=_-]+$/.test(body)) {
    return reply(`${resolved.site.label} did not return a Path of Building code.`, 502);
  }
  // Shared builds don't change once published, so browsers and the CDN may cache them.
  return reply(body, 200, { "cache-control": "public, max-age=86400" });
}
