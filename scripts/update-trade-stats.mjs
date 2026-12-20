// Saves a copy of the trade site's stat list to public/data/trade-stats.json.
// The site uses it when /api/stats cannot reach pathofexile.com (for example if
// the trade site refuses requests from Cloudflare). Run it from your own computer:
//   npm run stats:update
import { writeFile } from "node:fs/promises";

const res = await fetch("https://www.pathofexile.com/api/trade2/data/stats", {
  headers: { "user-agent": "monkey-poe2/0.1 (free fan-made PoE2 helper website; github.com/JamesRr06/monkey-poe2)" },
});
if (!res.ok) throw new Error(`Trade site answered HTTP ${res.status}`);
const data = await res.json();
const stats = [];
for (const group of data.result ?? []) {
  for (const e of group.entries ?? []) if (e.id && e.text && e.type) stats.push({ id: e.id, text: e.text, type: e.type });
}
if (!stats.length) throw new Error("No stats in the answer");
await writeFile(new URL("../public/data/trade-stats.json", import.meta.url), JSON.stringify({ stats, savedAt: new Date().toISOString() }));
console.log(`Saved ${stats.length} stats.`);
