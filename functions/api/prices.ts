// Cloudflare Pages Function: GET /api/prices?group=exchange|uniques[&league=<name>]
import { fetchPrices, type ProxyResult } from "../../src/server/pricesProxy.ts";

export const onRequestGet: PagesFunction = async (context) => {
  const params = new URL(context.request.url).searchParams;
  return cached(context, () => fetchPrices(params.get("group") ?? "", params.get("league")));
};

// Serves Cloudflare's edge-cached copy when there is one; otherwise computes the answer
// and keeps it for as long as its cache-control header allows.
async function cached(context: EventContext<unknown, string, unknown>, produce: () => Promise<ProxyResult>): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(context.request.url).toString(), { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const { status, body, headers } = await produce();
  const response = new Response(body, { status, headers });
  if (status === 200) context.waitUntil(cache.put(key, response.clone()));
  return response;
}
