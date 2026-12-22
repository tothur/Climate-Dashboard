import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
// @ts-expect-error: plain JavaScript, as all scripts
import { packedClimateSeries } from "./scripts/pack-series.mjs";

/**
 * On the site every deploy brings a fresh Hungarian energy snapshot. While
 * developing, the server refreshes its own copy instead, whenever the page asks
 * for it and it is over 15 minutes old, and leaves the tracked file alone.
 */
function freshEnergySnapshot(): Plugin {
  let file = "";
  const maxAgeMs = 15 * 60_000;
  let triedAt = 0;
  let refresh: ChildProcess | null = null;
  const read = () => {
    try {
      const text = readFileSync(file, "utf8");
      return { text, madeAt: Date.parse(JSON.parse(text).generatedAt) };
    } catch {
      return null;
    }
  };
  return {
    name: "fresh-energy-snapshot",
    apply: "serve",
    // MAVIR refuses overlapping requests, so a restarted server must not leave one behind.
    buildEnd() {
      refresh?.kill();
    },
    configureServer(server) {
      const { root } = server.config;
      file = path.join(root, "node_modules/.cache/energy/hungary-latest.json");
      server.middlewares.use("/data/energy/hungary-latest.json", (_request, response, next) => {
        const own = read();
        if (Date.now() - Math.max(own?.madeAt ?? 0, triedAt) > maxAgeMs) {
          triedAt = Date.now();
          server.config.logger.info("Refreshing the Hungarian energy data (about 40 seconds)…", { timestamp: true });
          refresh = spawn(process.execPath, ["scripts/update-energy-data.mjs"], {
            cwd: root,
            env: { ...process.env, ENERGY_OUTPUT: file },
            stdio: ["ignore", "ignore", "inherit"],
          });
          refresh.on("error", (error) => server.config.logger.error(error.message));
        }
        if (!own) return next();
        response.setHeader("content-type", "application/json");
        response.setHeader("cache-control", "no-store");
        response.end(own.text);
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), freshEnergySnapshot(), packedClimateSeries()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          // echarts draws through zrender; the two load together, and only for the Climate system page.
          if (/\/(echarts|zrender|tslib)\//.test(id)) return "vendor-echarts";
          if (id.includes("/react/") || id.includes("/react-dom/")) return "vendor-react";
          if (id.includes("/zod/")) return "vendor-zod";
          return "vendor";
        },
      },
    },
  },
});
