import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const inPublic = (path) => existsSync(new URL(`../public/${path}`, import.meta.url));

/** Width, height and colour type, from the PNG's header. */
function png(path) {
  const bytes = readFileSync(new URL(`../public/${path}`, import.meta.url));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] };
}

test("every icon the page, the manifest and the service worker name exists", () => {
  const page = [...read("index.html").matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="\/([^"]+)"/g)].map((match) => match[1]);
  const manifest = JSON.parse(read("public/manifest.webmanifest")).icons.map((icon) => icon.src);
  // One missing file here would make the whole offline install fail.
  const shell = [...read("public/service-worker.js").matchAll(/"\.\/([\w-]+\.(?:svg|png))"/g)].map((match) => match[1]);
  const header = read("src/app/App.tsx").match(/APP_ICON_URL = `\$\{import\.meta\.env\.BASE_URL\}([^`]+)`/)[1];
  assert.ok(page.length >= 3 && manifest.length >= 2 && shell.length >= 4);
  for (const file of [...page, ...manifest, ...shell, header]) assert.ok(inPublic(file), `${file} is missing from public/`);
});

test("home screen icons have their stated size and no transparency", () => {
  for (const [file, size] of [["apple-touch-icon.png", 180], ["pwa-192.png", 192], ["pwa-512.png", 512]]) {
    assert.deepEqual(png(file), { width: size, height: size, colorType: 2 }, file);
  }
});
