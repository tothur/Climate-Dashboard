/**
 * The build's last step: packs the decade files into two small ones for the
 * page (src/data/compact-series.ts), and names them in the site's core file.
 * The decade files stay on the site as they are; the page reads them when the
 * packed ones are missing.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { transformWithEsbuild } from "vite";

import { CORE_FILE_NAME, loadPublishedDataset } from "./dataset-format.mjs";

const FORMAT_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/compact-series.ts");

/** The page's own packing code, which is TypeScript. */
export async function loadFormat() {
  const { code } = await transformWithEsbuild(await readFile(FORMAT_FILE, "utf8"), FORMAT_FILE, { sourcemap: false });
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

/** The past decades change rarely, so a returning visitor only fetches the current one again. */
export async function packDataset(series) {
  const { packSeries, unpackSeries } = await loadFormat();
  const latest = Object.values(series).reduce((date, points) => (points.at(-1)?.date > date ? points.at(-1).date : date), "");
  const decade = `${latest.slice(0, 3)}0-01-01`;
  const part = (keep) =>
    Object.fromEntries(Object.entries(series).map(([key, points]) => [key, points.filter(keep)]).filter(([, points]) => points.length));
  return [
    ["past", part((point) => point.date < decade)],
    ["recent", part((point) => point.date >= decade)],
  ].map(([name, points]) => {
    const packed = packSeries(points);
    const body = JSON.stringify(packed);
    const back = unpackSeries(JSON.parse(body));
    for (const key of Object.keys(points)) {
      if (!isDeepStrictEqual(back[key], points[key])) throw new Error(`${key} changed when it was packed`);
    }
    return { name, body };
  });
}

export async function writePackedDataset(dataDir) {
  const dataset = await loadPublishedDataset(dataDir);
  if (!dataset) throw new Error("No published dataset");
  const files = await packDataset(dataset.series);
  await mkdir(join(dataDir, "packed"), { recursive: true });
  const packed = [];
  for (const { name, body } of files) {
    const path = `packed/${name}.json`;
    await writeFile(join(dataDir, path), body, "utf8");
    packed.push({ path, token: createHash("sha1").update(body).digest("hex").slice(0, 12) });
  }
  const corePath = join(dataDir, CORE_FILE_NAME);
  const core = JSON.parse(await readFile(corePath, "utf8"));
  await writeFile(corePath, `${JSON.stringify({ ...core, packed })}\n`, "utf8");
}

/** The site still works without the packed files, so a failure here never stops a deploy. */
export function packedClimateSeries() {
  let dataDir = "";
  return {
    name: "packed-climate-series",
    apply: "build",
    configResolved(config) {
      dataDir = resolve(config.root, config.build.outDir, "data");
    },
    async closeBundle() {
      try {
        await writePackedDataset(dataDir);
      } catch (error) {
        this.warn(`The climate series were not packed: ${error.message}`);
      }
    },
  };
}
