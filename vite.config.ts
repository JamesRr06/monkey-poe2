import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fetchBuildCode } from "./src/server/buildProxy.ts";
import { fetchPrices } from "./src/server/pricesProxy.ts";
import { fetchStats } from "./src/server/statsProxy.ts";

/** Serves /api/build, /api/prices and /api/stats during `npm run dev`, like the Cloudflare Pages Function does in production. */
function devBuildApi(): Plugin {
  return {
    name: "dev-build-api",
    configureServer(server) {
      server.middlewares.use("/api/build", async (req, res) => {
        const url = new URL(req.url ?? "", "http://localhost");
        const { status, body, headers } = await fetchBuildCode(url.searchParams.get("url") ?? "");
        res.writeHead(status, headers);
        res.end(body);
      });
      server.middlewares.use("/api/prices", async (req, res) => {
        const url = new URL(req.url ?? "", "http://localhost");
        const { status, body, headers } = await fetchPrices(url.searchParams.get("group") ?? "", url.searchParams.get("league"));
        res.writeHead(status, headers);
        res.end(body);
      });
      server.middlewares.use("/api/stats", async (_req, res) => {
        const { status, body, headers } = await fetchStats();
        res.writeHead(status, headers);
        res.end(body);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devBuildApi()],
  test: {
    environment: "happy-dom",
  },
});
