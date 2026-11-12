import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, stat, mkdir, readFile, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import runtime from "../templates/desktop/runtime.cjs";
import release from "../templates/desktop/release.cjs";
import pathsModule from "../templates/desktop/paths.cjs";
import { resolvePipelineTargets, teamcityScaffoldFiles } from "../src/teamcity-scaffold.js";

test("nested desktop build resolves the workspace before invoking the toolchain", { skip: process.platform === "win32" }, async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "desktop-nested-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const relativeModule = "apps/sales/orders";
  const files = teamcityScaffoldFiles(root, "orders", { targets: ["desktop"], relativeModule });
  for (const [file, content] of files) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const settings = files.find(([name]) => name.endsWith("settings.kts"))[1];
  assert.match(settings, /node apps\/sales\/orders\/desktop\/build.cjs/);
  assert.match(settings, /apps\/sales\/orders\/desktop\/dist\/SHA256SUMS/);
  await writeFile(path.join(root, "project.yaml"), "modules: []\n");
  await mkdir(path.join(root, "jdk/jmods"), { recursive: true });
  await mkdir(path.join(root, "jdk/bin"));
  const java = path.join(root, "jdk/bin/java");
  const javaProperties = (version, architecture) => '#!/usr/bin/env node\nconsole.error(' +
    JSON.stringify(`    java.specification.version = ${version}\n    os.arch = ${architecture}`) + ');\n';
  const nativeJavaArchitecture = process.arch === "arm64" ? "aarch64" : "amd64";
  await writeFile(java, javaProperties(21, nativeJavaArchitecture), { mode: 0o700 });
  await mkdir(path.join(root, relativeModule, "ui"));
  // 桌面壳只读构建期变量；标题/logo/主题由内置 SQLite 的 infra_config 种子在运行期下发。
  await writeFile(path.join(root, relativeModule, "ui/.env"), [
    "VITE_APP_ID=orders",
    "VITE_BASE_PATH=/",
    "VITE_API_BASE=/admin-api",
    "VITE_DATA_MODE=api",
    "",
  ].join("\n"));
  await writeFile(path.join(root, "kotlin"), '#!/usr/bin/env node\nconsole.log("WORKSPACE=" + process.cwd()); process.exit(79);\n', { mode: 0o700 });
  const result = spawnSync(process.execPath, [path.join(root, relativeModule, "desktop/build.cjs")], {
    cwd: tmpdir(), encoding: "utf8",
    env: { ...process.env, CODE_STUDIO_LAYOUT: "legacy", JAVA_HOME: path.join(root, "jdk"), DESKTOP_BUILD_MODE: "development" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /kotlin failed: 79/);
  assert.ok(result.stdout.includes("WORKSPACE=" + await realpath(root)));
  for (const [version, architecture] of [[17, nativeJavaArchitecture], [21, process.arch === "arm64" ? "amd64" : "aarch64"]]) {
    await writeFile(java, javaProperties(version, architecture));
    const rejected = spawnSync(process.execPath, [path.join(root, relativeModule, "desktop/build.cjs")], {
      encoding: "utf8",
      env: { ...process.env, JAVA_HOME: path.join(root, "jdk"), DESKTOP_BUILD_MODE: "development" },
    });
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /JDK 21\+ matching/);
    assert.doesNotMatch(rejected.stdout, /WORKSPACE=/);
  }
  for (const unsafe of ["../orders", "apps/../orders", "apps/sales;orders", "apps/sales/$orders"]) {
    assert.throws(() => teamcityScaffoldFiles(root, "orders", { targets: ["desktop"], relativeModule: unsafe }), /safe relative directory/);
  }
  await writeFile(java, javaProperties(21, nativeJavaArchitecture));
  await writeFile(path.join(root, "kotlin"), '#!/usr/bin/env node\nprocess.exit(0);\n', { mode: 0o700 });
  await writeFile(path.join(root, relativeModule, "ui/package.json"), JSON.stringify({ packageManager: "pnpm@10.33.2" }));
  await mkdir(path.join(root, "bin"));
  await writeFile(path.join(root, "bin/corepack"), `#!/usr/bin/env node
console.log("MANAGER=" + process.argv.slice(2).join(" "));
console.log("RENDERER=" + process.cwd());
process.exit(process.argv.includes("build") ? 78 : 0);
`, { mode: 0o700 });
  const renderer = spawnSync(process.execPath, [path.join(root, relativeModule, "desktop/build.cjs")], {
    cwd: tmpdir(), encoding: "utf8",
    env: { ...process.env, PATH: path.join(root, "bin") + path.delimiter + process.env.PATH,
      JAVA_HOME: path.join(root, "jdk"), DESKTOP_BUILD_MODE: "development" },
  });
  assert.equal(renderer.status, 1);
  assert.match(renderer.stdout, /MANAGER=pnpm install --frozen-lockfile/);
  assert.match(renderer.stdout, /MANAGER=pnpm run build/);
  assert.ok(renderer.stdout.includes("RENDERER=" + await realpath(path.join(root, relativeModule, "ui"))));
  assert.match(renderer.stderr, /corepack failed: 78/);
});

test("release preflight rejects missing or partial notarization without leaking credentials", () => {
  assert.deepEqual(release.releaseOptions("darwin", {}), { mode: "development", args: [] });
  assert.throws(() => release.releaseOptions("darwin", { DESKTOP_BUILD_MODE: "typo" }), /DESKTOP_BUILD_MODE/);
  for (const credentials of [{}, { APPLE_ID: "private-value" },
    { APPLE_ID: "private-value", APPLE_KEYCHAIN_PROFILE: "profile" }]) {
    assert.throws(() => release.releaseOptions("darwin", { DESKTOP_BUILD_MODE: "release", ...credentials }), (error) => {
      assert.match(error.message, /complete Apple notarization/);
      assert.doesNotMatch(error.message, /private-value/);
      return true;
    });
  }
  const options = release.releaseOptions("darwin", {
    DESKTOP_BUILD_MODE: "release", APPLE_TEAM_ID: "team", APPLE_KEYCHAIN_PROFILE: "profile",
  });
  assert.ok(options.args.includes("-c.forceCodeSigning=true"));
  assert.ok(options.args.includes("-c.mac.notarize=true"));
  assert.ok(release.releaseOptions("win32", { DESKTOP_BUILD_MODE: "release" }).args.includes("-c.forceCodeSigning=true"));
});

test("release verification propagates platform verification failure", () => {
  assert.throws(() => release.verifyRelease("darwin", "/tmp/App.app/Contents/MacOS/App", "/tmp", (command, args) => {
    assert.equal(command, "codesign");
    assert.equal(args.at(-1), "/tmp/App.app");
    throw new Error("Invalid signature");
  }), /Invalid signature/);
});

test("installer checksums cover actual bytes and reject empty artifact directories", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-checksums-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(release.writeChecksums(directory), /No native installer/);
  await writeFile(path.join(directory, "Application.dmg"), "abc");
  await writeFile(path.join(directory, "unrelated.log"), "ignored");
  await release.writeChecksums(directory);
  assert.equal(await readFile(path.join(directory, "SHA256SUMS"), "utf8"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  Application.dmg\n");
});

test("desktop health accepts Studio's success envelope and rejects business failures", () => {
  assert.equal(runtime.isHealthyStatus({ code: 0, msg: "", data: { status: "UP" } }), true);
  assert.equal(runtime.isHealthyStatus({ status: "UP" }), true);
  for (const body of [null, {}, { status: "DOWN" }, { code: 0 },
    { code: 500, status: "UP", data: { status: "UP" } }, { code: 0, data: { status: "DOWN" } }]) {
    assert.equal(runtime.isHealthyStatus(body), false);
  }
});

test("desktop serves SPA resources and forwards authenticated HTTP requests", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-http-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, "index.html"), "<h1>Application</h1>");
  await writeFile(path.join(directory, "main.js"), "export const ready = true;");
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    response.writeHead(201, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ url: request.url, method: request.method, token: request.headers.authorization, body }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const handle = runtime.createProtocolHandler(directory, "http://127.0.0.1:" + server.address().port, {
    basePath: "/console/", apiBase: "/admin-api",
  });
  const page = await handle(new Request("app://desktop/console/orders/1"));
  assert.equal(await page.text(), "<h1>Application</h1>");
  const script = await handle(new Request("app://desktop/console/main.js"));
  assert.match(script.headers.get("Content-Type"), /javascript/);
  assert.equal((await handle(new Request("app://desktop/console/missing.js"))).status, 404);
  assert.equal((await handle(new Request("app://desktop/console/..%2Fsecret"))).status, 403);
  assert.equal((await handle(new Request("app://other/console/"))).status, 403);
  const response = await handle(new Request("app://desktop/admin-api/orders?limit=1", {
    method: "POST", body: "payload", headers: { Authorization: "Bearer example" },
  }));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    url: "/admin-api/orders?limit=1", method: "POST", token: "Bearer example", body: "payload",
  });
});

test("desktop secret persists and an unavailable bundled JVM fails promptly", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-backend-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const secret = await runtime.persistentSecret(directory);
  assert.equal(await runtime.persistentSecret(directory), secret);
  if (process.platform !== "win32") assert.equal((await stat(path.join(directory, "jwt-secret"))).mode & 0o777, 0o600);
  await assert.rejects(runtime.startBackend(directory, directory), /ENOENT/);
});

test("pipeline targets are deterministic and application identifiers cannot inject DSL", () => {
  assert.deepEqual(resolvePipelineTargets(["desktop", "web", "desktop"]), ["web", "desktop"]);
  assert.deepEqual(resolvePipelineTargets(), ["web"]);
  assert.throws(() => resolvePipelineTargets("desktop"), /array/);
  assert.throws(() => teamcityScaffoldFiles("/tmp", 'bad"id'), /application id/);
  const files = teamcityScaffoldFiles("/tmp", "1-app");
  const settings = files.find(([name]) => name.endsWith("settings.kts"))[1];
  assert.match(settings, /Application_App_1_app/);
  assert.ok(settings.includes("${'$'}{APPLICATION_UPSTREAM_BASE_URL%/}"));
  assert.ok(settings.includes("printf '%s\\n'"));
});

async function handshakeFixture(t, mode) {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-handshake-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, "jre/bin"), { recursive: true });
  const source = await readFile(new URL("./fixtures/desktop/handshake-backend.cjs.fixture", import.meta.url));
  await writeFile(path.join(directory, "jre/bin/java"), source, { mode: 0o700 });
  await writeFile(path.join(directory, "fixture-mode"), mode);
  return directory;
}

test("backend puts logs and launch handshake outside persistent data", { skip: process.platform === "win32" }, async (t) => {
  const directory = await handshakeFixture(t, "valid");
  const paths = pathsModule.resolvePaths("example", { isolated: directory });
  pathsModule.preparePaths(paths);
  const backend = await runtime.startBackend(directory, paths);
  try {
    assert.equal(backend.logPath, path.join(paths.state, "logs/backend.log"));
    assert.equal((await readdir(paths.runtime)).filter((name) => name.startsWith(".backend-launch-")).length, 1);
    assert.ok((await stat(path.join(paths.data, "secrets/jwt-secret"))).isFile());
    assert.ok(!(await readdir(paths.data)).some((name) => name.startsWith(".backend-launch-") || name === "backend.log" || name === "jwt-secret"));
  } finally { await backend.stop(); }
  assert.deepEqual(await readdir(paths.runtime), []);
});

test("backend handshake discovers bound ports, ignores old readiness and reaps children", { skip: process.platform === "win32" }, async (t) => {
  const directories = await Promise.all([handshakeFixture(t, "valid"), handshakeFixture(t, "valid")]);
  await mkdir(path.join(directories[0], ".backend-launch-stale"));
  await writeFile(path.join(directories[0], ".backend-launch-stale/ready.json"), "stale");
  const running = [];
  const pids = [];
  try {
    for (const directory of directories) running.push(await runtime.startBackend(directory, directory));
    assert.notEqual(running[0].origin, running[1].origin);
    for (const backend of running) {
      const response = await fetch(backend.origin + "/actuator/health");
      pids.push((await response.json()).data.pid);
    }
  } finally {
    await Promise.all(running.map((backend) => backend.stop()));
  }
  for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  for (const directory of directories) {
    assert.deepEqual((await readdir(directory)).filter((name) => name.startsWith(".backend-launch-") && name !== ".backend-launch-stale"), []);
  }
});

test("invalid sidecar identity fails before HTTP probing and cleans launch files", { skip: process.platform === "win32" }, async (t) => {
  for (const mode of ["pid", "launch", "port", "json", "exit"]) {
    await t.test(mode, async (t) => {
      const directory = await handshakeFixture(t, mode);
      await assert.rejects(runtime.startBackend(directory, directory), mode === "exit" ? /Backend exited/ : mode === "json" ? SyntaxError : /Invalid backend readiness handshake/);
      await assert.rejects(stat(path.join(directory, "health-requested")), { code: "ENOENT" });
      assert.deepEqual((await readdir(directory)).filter((name) => name.startsWith(".backend-launch-")), []);
    });
  }
});
