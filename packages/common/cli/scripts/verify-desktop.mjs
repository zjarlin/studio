// Explicit integration command: requires a native JDK, kotlinc, Maven and a display.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { teamcityScaffoldFiles } from "../src/teamcity-scaffold.js";

const root = mkdtempSync(path.join(os.tmpdir(), "studio-desktop-smoke-"));
const directory = path.join(root, "apps/example/desktop");
const staged = path.join(directory, "staged");
const fixture = fileURLToPath(new URL("../test/fixtures/desktop/", import.meta.url));
const javaHome = process.env.JAVA_HOME;
if (!javaHome) throw new Error("Set JAVA_HOME to a native JDK");
console.log("Desktop smoke artifacts: " + root);
function run(command, args, cwd = directory) {
  const environment = { ...process.env };
  delete environment.NODE_OPTIONS;
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(command, args, { cwd, env: environment, stdio: "inherit", timeout: 300_000 });
  if (result.error || result.status !== 0) throw result.error || new Error(command + " failed: " + result.status);
}
for (const [file, content] of teamcityScaffoldFiles(root, "example", { targets: ["desktop"] })) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}
mkdirSync(path.join(staged, "backend"), { recursive: true });
mkdirSync(path.join(staged, "renderer"), { recursive: true });
cpSync(path.join(fixture, "index.html"), path.join(staged, "renderer/index.html"));
cpSync(path.join(fixture, "probe.js.fixture"), path.join(staged, "renderer/probe.js"));
cpSync(path.join(directory, "desktop.yaml"), path.join(staged, "desktop.yaml"));
// 桌面壳只认构建期产物里的三项（其余配置运行时由后端下发）。
writeFileSync(path.join(staged, "build-config.json"), JSON.stringify({ appId: "example", basePath: "/", apiBase: "/admin-api" }));
run("mvn", ["-q", "dependency:get", "-Dartifact=org.xerial:sqlite-jdbc:3.53.4.0", "-Dtransitive=false"]);
const jdbc = path.join(os.homedir(), ".m2/repository/org/xerial/sqlite-jdbc/3.53.4.0/sqlite-jdbc-3.53.4.0.jar");
cpSync(jdbc, path.join(staged, "backend/sqlite.jar"));
run("kotlinc", [path.join(fixture, "Backend.kt"), "-include-runtime", "-d", path.join(staged, "backend/application.jar")]);
const manifest = path.join(root, "manifest.mf");
writeFileSync(manifest, "Class-Path: sqlite.jar\n\n");
run(path.join(javaHome, "bin/jar"), ["--update", "--file", path.join(staged, "backend/application.jar"), "--manifest", manifest]);
run(path.join(javaHome, "bin/jlink"), ["--module-path", path.join(javaHome, "jmods"), "--add-modules", "ALL-MODULE-PATH", "--strip-debug", "--no-header-files", "--no-man-pages", "--output", path.join(staged, "jre")]);
run("npm", ["ci", "--no-audit", "--no-fund"]);
const data = path.join(root, "user-data");
mkdirSync(data);
run("npm", ["run", "smoke", "--", "--desktop-smoke-data=" + data]);
// A real native installer and packaged process are checked on macOS in this harness.
if (process.platform !== "darwin") throw new Error("Installer fixture harness currently covers macOS only");
run("npm", ["run", "dist"]);
const executable = path.join(directory, "dist", process.arch === "arm64" ? "mac-arm64" : "mac", "example.app/Contents/MacOS/example");
const packagedData = path.join(root, "packaged-user-data");
mkdirSync(packagedData);
run(executable, ["--desktop-smoke", "--desktop-smoke-data=" + packagedData]);
const database = readFileSync(path.join(packagedData, "application.db"));
if (!database.includes(Buffer.from("desktop-sqlite-ok"))) throw new Error("Packaged renderer did not persist its probe value");
console.log("PASS: native installer, bundled JVM, SQLite read/write, renderer and shutdown. Artifacts: " + root);
