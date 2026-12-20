// Cloudflare Pages Function: GET /api/build?url=<share link>
import { fetchBuildCode } from "../../src/server/buildProxy.ts";

export const onRequestGet: PagesFunction = async ({ request }) => {
  const link = new URL(request.url).searchParams.get("url") ?? "";
  const { status, body, headers } = await fetchBuildCode(link);
  return new Response(body, { status, headers });
};
