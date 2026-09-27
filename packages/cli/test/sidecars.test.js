import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import sidecars from "../templates/desktop/sidecars.cjs";

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-sidecars-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, "resources"), { recursive: true });
  await mkdir(path.join(directory, "data"), { recursive: true });
  await mkdir(path.join(directory, "state/logs"), { recursive: true });
  await mkdir(path.join(directory, "runtime"), { recursive: true });
  return directory;
}

async function writeFixtureServer(directory) {
  const file = path.join(directory, "resources", "fixture-server.cjs");
  await writeFile(file, `
const { createServer } = require("node:http");
const port = Number(process.env.SIDECAR_PORT);
const server = createServer((request, response) => {
  if (request.url === "/health") { response.writeHead(200); response.end("ok"); return; }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ path: request.url, port }));
});
server.listen(port, "127.0.0.1", () => process.stdout.write("ready " + port + "\\n"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close(() => process.exit(0)));
`);
  return file;
}

test("sidecar manifest requires stable identity and safe routes", async (t) => {
  const directory = await fixture(t);
  const manifest = path.join(directory, "resources", "sidecars.json");
  const valid = { id: "node-red", command: "node", args: ["app.js"], route: "/node-red", healthPath: "/health" };
  await writeFile(manifest, JSON.stringify({ sidecars: [valid] }));
  assert.equal((await sidecars.readSidecarManifest(path.join(directory, "resources"))).length, 1);
  for (const invalid of [
    { ...valid, id: "NodeRed" },
    { ...valid, id: "node_red" },
    { ...valid, route: "//evil" },
    { ...valid, route: "node-red" },
    { ...valid, healthPath: "health" },
    { ...valid, command: "" },
  ]) {
    await writeFile(manifest, JSON.stringify({ sidecars: [invalid] }));
    await assert.rejects(sidecars.readSidecarManifest(path.join(directory, "resources")), /sidecar/);
  }
  await writeFile(manifest, JSON.stringify({ sidecars: [valid, valid] }));
  await assert.rejects(sidecars.readSidecarManifest(path.join(directory, "resources")), /Duplicate sidecar id/);
});

test("missing sidecar manifest is an empty runtime", async (t) => {
  const directory = await fixture(t);
  assert.deepEqual(await sidecars.readSidecarManifest(path.join(directory, "resources")), []);
  assert.deepEqual(await sidecars.startSidecars(path.join(directory, "resources"), directory), []);
});

test("sidecar starts, reports a loopback origin and is reaped", async (t) => {
  const directory = await fixture(t);
  await writeFixtureServer(directory);
  await writeFile(path.join(directory, "resources", "sidecars.json"), JSON.stringify({ sidecars: [{
    id: "fixture", command: "node", args: ["fixture-server.cjs"], route: "/fixture", healthPath: "/health",
  }]}));
  const running = await sidecars.startSidecars(path.join(directory, "resources"), directory);
  try {
    assert.equal(running.length, 1);
    assert.equal(running[0].route, "/fixture");
    assert.match(running[0].origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(running[0].origin + "/echo?x=1");
    assert.deepEqual(await response.json(), { path: "/echo?x=1", port: running[0].port });
    assert.match(await readFile(running[0].logPath, "utf8"), /ready/);
  } finally {
    await running[0].stop();
  }
});

test("optional sidecar failure does not abort the desktop host", async (t) => {
  const directory = await fixture(t);
  await writeFile(path.join(directory, "resources", "sidecars.json"), JSON.stringify({ sidecars: [{
    id: "missing", command: "definitely-not-a-real-binary", route: "/missing", healthPath: "/health", timeoutMillis: 1000,
  }]}));
  assert.deepEqual(await sidecars.startSidecars(path.join(directory, "resources"), directory), []);
});
