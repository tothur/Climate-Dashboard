import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformWithEsbuild } from "vite";

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), "../src/overview/climateMapGrid.ts");
const { code } = await transformWithEsbuild(await readFile(SOURCE, "utf8"), SOURCE, { sourcemap: false });
const { buildClimateMapGrid, mapPixel, GRID_WIDTH, GRID_HEIGHT, SCALE_CENTRE } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

const WIDTH = 1100;
const HEIGHT = 794;
const RAD = Math.PI / 180;
// 34 distinct cells; the two at the centre are white, as on the published bar.
const cellColor = (cell) => (cell === 16 || cell === 17 ? [255, 255, 255] : [20 + cell * 6, 90, 230 - cell * 6]);

/** A map in the published layout, coloured by `paint(lon, lat)` in degrees. */
function drawMap(paint) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  const put = (x, y, color) => data.set(color, (y * WIDTH + x) * 4);
  for (let lat = -90; lat <= 90; lat += 0.1) {
    for (let lon = -180; lon <= 180; lon += 0.1) {
      const [x, y] = mapPixel(lon * RAD, lat * RAD);
      put(Math.round(x), Math.round(y), paint(lon, lat));
    }
  }
  for (let y = 755; y < 766; y += 1) {
    for (let x = 11; x < 1090; x += 1) put(x, y, cellColor(Math.min(33, Math.floor(((x - 11) * 34) / 1079))));
  }
  return { data, width: WIDTH, height: HEIGHT };
}

function read(grid, lon, lat) {
  const cell = (Math.floor(((90 - lat) / 180) * GRID_HEIGHT) * GRID_WIDTH + Math.floor(((lon + 180) / 360) * GRID_WIDTH)) * 2;
  return { position: grid[cell], land: grid[cell + 1] };
}

test("the globe reads each colour back at the place the map draws it", () => {
  const inBox = (lon, lat, west, east, south, north) => lon > west && lon < east && lat > south && lat < north;
  const grid = buildClimateMapGrid(
    drawMap((lon, lat) => {
      if (Math.abs(lon - 20) < 0.3) return [0, 0, 0]; // a printed line across the globe
      if (inBox(lon, lat, -170, -120, -5, 5)) return cellColor(30);
      if (inBox(lon, lat, 100, 150, 50, 70)) return cellColor(5);
      if (inBox(lon, lat, -60, -40, -30, -5)) return [0x75, 0x75, 0x75];
      return cellColor(20);
    })
  );
  const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 0.35, `${what}: ${actual} is not ${expected}`);
  near(read(grid, -145, 0).position, 30.5, "warm box");
  near(read(grid, 125, 60).position, 5.5, "cold box");
  near(read(grid, 60, -40).position, 20.5, "background");
  near(read(grid, 20, 10).position, 20.5, "under a printed line");
  assert.ok(read(grid, -50, -17).land > 0.95, "land is marked as land");
  assert.ok(read(grid, 60, -40).land < 0.05, "sea is not marked as land");
});

test("white on the map reads as no anomaly", () => {
  const grid = buildClimateMapGrid(drawMap(() => [255, 255, 255]));
  assert.ok(Math.abs(read(grid, 0, 0).position - SCALE_CENTRE) < 0.01);
});

test("a map the globe cannot read is refused rather than drawn wrong", () => {
  assert.throws(() => buildClimateMapGrid(drawMap(() => [1, 2, 3])), /do not match/);
  assert.throws(() => buildClimateMapGrid({ data: new Uint8ClampedArray(40), width: 5, height: 2 }), /map size/);
  const unbarred = drawMap(() => [255, 255, 255]);
  unbarred.data.fill(255);
  assert.throws(() => buildClimateMapGrid(unbarred), /colour bar/);
});

test("the globe's line files hold whole polylines on the sphere", async () => {
  for (const name of ["coastline", "borders"]) {
    const file = await readFile(new URL(`../src/overview/${name}.bin`, import.meta.url));
    const raw = new Int16Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    let at = 0;
    let lines = 0;
    while (at < raw.length) {
      const count = raw[at];
      assert.ok(count >= 2, `${name}: a line of ${count} points`);
      for (let i = 0; i < count; i += 1) {
        assert.ok(Math.abs(raw[at + 1 + i * 2] / 180) <= 180 && Math.abs(raw[at + 2 + i * 2] / 180) <= 90, `${name}: a point off the map`);
      }
      at += 1 + count * 2;
      lines += 1;
    }
    assert.equal(at, raw.length, `${name}: the last line is cut short`);
    assert.ok(lines > 100, `${name}: only ${lines} lines`);
  }
});
