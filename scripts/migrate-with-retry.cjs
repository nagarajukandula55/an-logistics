/* eslint-disable @typescript-eslint/no-require-imports -- This build helper runs as CommonJS. */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

// Preview builds may point at the production database. Migrate isolated preview
// databases explicitly through the migration workflow before deploying them.
if (process.env.VERCEL_ENV === "preview") {
  process.stdout.write("Skipping database migrations during Preview build.\n");
  process.exit(0);
}

const prisma = path.join(path.dirname(require.resolve("prisma/package.json")), "build", "index.js");
const maxAttempts = 6;

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const result = spawnSync(process.execPath, [prisma, "migrate", "deploy"], {
    encoding: "utf8",
    env: process.env,
  });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status === 0) process.exit(0);

  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  const lockTimeout = output.includes("P1002") && output.includes("advisory lock");
  if (!lockTimeout || attempt === maxAttempts) {
    process.exit(result.status || 1);
  }

  const delayMs = attempt * 2000;
  process.stderr.write(`Migration lock busy; retrying in ${delayMs / 1000}s (${attempt}/${maxAttempts}).\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
}
