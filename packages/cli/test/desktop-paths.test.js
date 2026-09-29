import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import pathsModule from "../templates/desktop/paths.cjs";
import migration from "../templates/desktop/migration.cjs";
import secrets from "../templates/desktop/secrets.cjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-layout-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const paths = pathsModule.resolvePaths("example", { home: root, temporary: root, env: {}, platform: "darwin" });
  const legacy = path.join(root, "old-profile");
  fs.mkdirSync(legacy);
  return { root, paths, legacy };
}

test("XDG defaults and absolute overrides are isolated by stable application id", (t) => {
  const { root, paths } = fixture(t);
  assert.equal(paths.config, path.join(root, ".config/code-studio/desktop/example"));
  assert.equal(paths.data, path.join(root, ".local/share/code-studio/desktop/example"));
  assert.equal(paths.state, path.join(root, ".local/state/code-studio/desktop/example"));
  assert.equal(paths.cache, path.join(root, ".cache/code-studio/desktop/example"));
  const env = { XDG_CONFIG_HOME: path.join(root, "custom-config"), XDG_DATA_HOME: "relative", XDG_CACHE_HOME: "", XDG_STATE_HOME: path.join(root, "custom-state") };
  const custom = pathsModule.resolvePaths("example", { home: root, temporary: root, env });
  assert.equal(custom.config, path.join(root, "custom-config/code-studio/desktop/example"));
  assert.equal(custom.data, paths.data);
  assert.equal(custom.cache, paths.cache);
  assert.notEqual(pathsModule.resolvePaths("other", { home: root, temporary: root, env }).data, paths.data);
  for (const id of ["../escape", "a/b", "a..b", ""]) assert.throws(() => pathsModule.resolvePaths(id), /Invalid/);
  const windows = pathsModule.resolvePaths("example", { platform: "win32", home: root, temporary: root, env: { LOCALAPPDATA: path.join(root, "local") } });
  assert.equal(windows.config, path.join(root, "local/code-studio/desktop/example/config"));
});

test("runtime directories require private ownership and reject symlink fallback", { skip: process.platform === "win32" }, (t) => {
  const { root } = fixture(t);
  const runtime = path.join(root, "runtime");
  fs.mkdirSync(runtime, { mode: 0o700 });
  const options = { home: root, temporary: root, env: { XDG_RUNTIME_DIR: runtime } };
  assert.equal(pathsModule.resolvePaths("example", options).runtime, path.join(runtime, "code-studio/desktop/example"));
  fs.chmodSync(runtime, 0o755);
  assert.notEqual(pathsModule.resolvePaths("example", options).runtime, path.join(runtime, "code-studio/desktop/example"));
  const fallback = path.join(root, "code-studio-runtime-" + process.getuid());
  fs.rmSync(fallback, { recursive: true });
  fs.symlinkSync(runtime, fallback);
  assert.throws(() => pathsModule.resolvePaths("example", options), /symlink/);
});

test("migration snapshots committed WAL, preserves objects and browser login data, and never reimports", (t) => {
  const { paths, legacy } = fixture(t);
  const db = new DatabaseSync(path.join(legacy, "application.db"));
  t.after(() => db.close());
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE example (value TEXT); INSERT INTO example VALUES ('persisted')");
  assert.ok(fs.statSync(path.join(legacy, "application.db-wal")).size > 0);
  fs.mkdirSync(path.join(legacy, "objects"));
  fs.writeFileSync(path.join(legacy, "objects/file.txt"), "attachment");
  fs.mkdirSync(path.join(legacy, "Local Storage"));
  fs.writeFileSync(path.join(legacy, "Local Storage/login"), "existing-session");
  fs.mkdirSync(path.join(legacy, "Cache"));
  fs.writeFileSync(path.join(legacy, "Cache/disposable"), "cache");
  fs.writeFileSync(path.join(legacy, "jwt-secret"), "existing-secret-".repeat(4));
  fs.writeFileSync(path.join(legacy, "backend.log"), "previous-log");
  migration.migrateLegacy(paths, legacy);
  pathsModule.preparePaths(paths);
  const copy = new DatabaseSync(path.join(paths.data, "application.db"));
  assert.equal(copy.prepare("SELECT value FROM example").get().value, "persisted");
  copy.exec("UPDATE example SET value='after-upgrade'");
  copy.close();
  assert.equal(fs.readFileSync(path.join(paths.data, "objects/file.txt"), "utf8"), "attachment");
  assert.equal(fs.readFileSync(path.join(paths.profile, "Local Storage/login"), "utf8"), "existing-session");
  assert.equal(fs.readFileSync(path.join(paths.state, "logs/backend-legacy.log"), "utf8"), "previous-log");
  assert.equal(fs.readFileSync(path.join(paths.data, "secrets/jwt-secret"), "utf8"), "existing-secret-".repeat(4));
  assert.ok(fs.statSync(path.join(paths.cache, "code")).isDirectory());
  assert.ok(!fs.existsSync(path.join(paths.profile, "Cache")));
  migration.migrateLegacy(paths, legacy);
  const reopened = new DatabaseSync(path.join(paths.data, "application.db"));
  assert.equal(reopened.prepare("SELECT value FROM example").get().value, "after-upgrade");
  reopened.close();
  assert.equal(db.prepare("SELECT value FROM example").get().value, "persisted");
});

test("migration refuses live backend and occupied target without deleting source", (t) => {
  const { paths, legacy } = fixture(t);
  const launch = path.join(legacy, ".backend-launch-active");
  fs.mkdirSync(launch);
  fs.writeFileSync(path.join(launch, "ready.json"), JSON.stringify({ pid: process.pid }));
  assert.throws(() => migration.migrateLegacy(paths, legacy), /Close the previous/);
  assert.ok(!fs.existsSync(paths.data));
  fs.rmSync(launch, { recursive: true });
  fs.mkdirSync(paths.data, { recursive: true });
  fs.writeFileSync(path.join(paths.data, "application.db"), "existing");
  assert.throws(() => migration.migrateLegacy(paths, legacy), /Refusing to overwrite/);
  assert.equal(fs.readFileSync(path.join(paths.data, "application.db"), "utf8"), "existing");
});

test("corrupt SQLite rolls back staging and permits a clean retry", (t) => {
  const { paths, legacy } = fixture(t);
  const file = path.join(legacy, "application.db");
  fs.writeFileSync(file, "invalid-sqlite".repeat(100));
  assert.throws(() => migration.migrateLegacy(paths, legacy));
  assert.ok(!fs.existsSync(paths.data));
  assert.deepEqual(fs.readdirSync(path.dirname(paths.data)), []);
  fs.unlinkSync(file);
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE example(id INTEGER)");
  db.close();
  migration.migrateLegacy(paths, legacy);
  assert.ok(fs.existsSync(path.join(paths.data, "application.db")));
});

test("smoke directories and preferences never write the real user home", (t) => {
  const { root } = fixture(t);
  const isolated = path.join(root, "smoke");
  const paths = pathsModule.resolvePaths("example", { isolated });
  pathsModule.preparePaths(paths);
  assert.equal(paths.data, isolated);
  for (const directory of Object.values(paths)) assert.ok(directory.startsWith(isolated));
  assert.deepEqual(pathsModule.readPreferences(paths), { window: { width: 1440, height: 900 } });
  fs.writeFileSync(path.join(paths.config, "settings.json"), JSON.stringify({ window: { width: 1200, height: 800 } }));
  assert.equal(pathsModule.readPreferences(paths).window.width, 1200);
  fs.writeFileSync(path.join(paths.config, "settings.json"), "{}");
  assert.throws(() => pathsModule.readPreferences(paths), /Invalid desktop window settings/);
});

test("JWT protection migrates the existing key and never regenerates on credential storage failure", async (t) => {
  const { root } = fixture(t);
  const directory = path.join(root, "secrets");
  fs.mkdirSync(directory);
  const original = "preserve-existing-jwt-key-".repeat(3);
  fs.writeFileSync(path.join(directory, "jwt-secret"), original);
  // 测试替身只用于验证凭据后端的调用及失败传播，不作为加密实现。
  const protection = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from("test:" + value),
    decryptString: (value) => value.toString().slice(5),
  };
  assert.equal(await secrets.persistentSecret(directory, protection), original);
  assert.ok(!fs.existsSync(path.join(directory, "jwt-secret")));
  assert.equal(await secrets.persistentSecret(directory, protection), original);
  await assert.rejects(secrets.persistentSecret(directory), /cannot unlock/);
  await assert.rejects(secrets.persistentSecret(directory, { ...protection, decryptString: () => { throw new Error("locked"); } }), /locked/);
});

test("Linux basic_text backend uses an explicit private plaintext fallback", async (t) => {
  const { root } = fixture(t);
  const directory = path.join(root, "fallback-secrets");
  const protection = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "basic_text", encryptString: () => { throw new Error("must not call basic_text encryption"); } };
  const first = await secrets.persistentSecret(directory, protection);
  assert.equal(await secrets.persistentSecret(directory, protection), first);
  assert.ok(!fs.existsSync(path.join(directory, "jwt-secret.enc")));
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(directory, "jwt-secret")).mode & 0o777, 0o600);
});
