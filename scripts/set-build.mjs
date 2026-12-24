#!/usr/bin/env node
// Stamps a new version: the BUILD line in index.html and version.txt, which
// the app reads to learn that there is a newer one. The two have to agree —
// check-html.mjs refuses when they do not — so they are written together.
//
//   node scripts/set-build.mjs                    now
//   node scripts/set-build.mjs 20261224-183000    that moment
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("index.html", "utf8");
const line = /const BUILD = "(\d{8}-\d{6})";/;
const was = (src.match(line) ?? [])[1];
const now = process.argv[2] ?? new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
if (!was || !/^\d{8}-\d{6}$/.test(now)) {
  console.error("no BUILD line in index.html, or not a version: " + now);
  process.exit(2);
}
// versions are compared as text, so a new one has to sort after the last
if (now <= was) {
  console.error(`${now} is not later than ${was}`);
  process.exit(1);
}
writeFileSync("index.html", src.replace(line, `const BUILD = "${now}";`));
writeFileSync("version.txt", now + "\n");
console.log(`${was} → ${now}`);
