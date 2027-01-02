const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

test('"use server" modules export only async actions and types', () => {
  for (const file of sourceFiles(path.join(__dirname, "..", "src"))) {
    const source = fs.readFileSync(file, "utf8");
    if (!/^\s*["']use server["'];?/m.test(source)) continue;
    assert.doesNotMatch(source, /^export\s+(?:const|let|var|class|function)\b/m, file);
  }
});
