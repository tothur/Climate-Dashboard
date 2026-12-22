var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
// @ts-expect-error: plain JavaScript, as all scripts
import { packedClimateSeries } from "./scripts/pack-series.mjs";
/**
 * On the site every deploy brings a fresh Hungarian energy snapshot. While
 * developing, the server refreshes its own copy instead, whenever the page asks
 * for it and it is over 15 minutes old, and leaves the tracked file alone.
 */
function freshEnergySnapshot() {
    var file = "";
    var maxAgeMs = 15 * 60000;
    var triedAt = 0;
    var refresh = null;
    var read = function () {
        try {
            var text = readFileSync(file, "utf8");
            return { text: text, madeAt: Date.parse(JSON.parse(text).generatedAt) };
        }
        catch (_a) {
            return null;
        }
    };
    return {
        name: "fresh-energy-snapshot",
        apply: "serve",
        // MAVIR refuses overlapping requests, so a restarted server must not leave one behind.
        buildEnd: function () {
            refresh === null || refresh === void 0 ? void 0 : refresh.kill();
        },
        configureServer: function (server) {
            var root = server.config.root;
            file = path.join(root, "node_modules/.cache/energy/hungary-latest.json");
            server.middlewares.use("/data/energy/hungary-latest.json", function (_request, response, next) {
                var _a;
                var own = read();
                if (Date.now() - Math.max((_a = own === null || own === void 0 ? void 0 : own.madeAt) !== null && _a !== void 0 ? _a : 0, triedAt) > maxAgeMs) {
                    triedAt = Date.now();
                    server.config.logger.info("Refreshing the Hungarian energy data (about 40 seconds)…", { timestamp: true });
                    refresh = spawn(process.execPath, ["scripts/update-energy-data.mjs"], {
                        cwd: root,
                        env: __assign(__assign({}, process.env), { ENERGY_OUTPUT: file }),
                        stdio: ["ignore", "ignore", "inherit"],
                    });
                    refresh.on("error", function (error) { return server.config.logger.error(error.message); });
                }
                if (!own)
                    return next();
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
                manualChunks: function (id) {
                    if (!id.includes("node_modules"))
                        return undefined;
                    // echarts draws through zrender; the two load together, and only for the Climate system page.
                    if (/\/(echarts|zrender|tslib)\//.test(id))
                        return "vendor-echarts";
                    if (id.includes("/react/") || id.includes("/react-dom/"))
                        return "vendor-react";
                    if (id.includes("/zod/"))
                        return "vendor-zod";
                    return "vendor";
                },
            },
        },
    },
});
