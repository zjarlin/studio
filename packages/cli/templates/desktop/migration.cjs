const fs = require("node:fs");
const path = require("node:path");
const { privateDirectory } = require("./paths.cjs");

const markerName = ".desktop-layout.json";
const excluded = new Set(["application.db", "application.db-wal", "application.db-shm", "application.db-journal", "objects", "jwt-secret", "backend.log", "SingletonLock", "SingletonCookie", "SingletonSocket", "DevToolsActivePort", "Cache", "Code Cache", "GPUCache", "GPUPersistentCache", "GraphiteDawnCache", "DawnGraphiteCache", "DawnWebGPUCache", "Shared Dictionary", "Crashpad", "Crash Reports", "logs"]);

function assertBackendStopped(legacy) {
  for (const entry of fs.readdirSync(legacy)) {
    if (!entry.startsWith(".backend-launch-")) continue;
    const ready = path.join(legacy, entry, "ready.json");
    if (!fs.existsSync(ready)) continue;
    const { pid } = JSON.parse(fs.readFileSync(ready, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) throw new Error("Invalid legacy backend PID");
    try { process.kill(pid, 0); }
    catch (error) {
      if (error.code === "ESRCH") continue;
      throw error;
    }
    throw new Error("Close the previous desktop backend before migration (PID " + pid + ")");
  }
}

// 在旧桌面单实例锁内运行；先生成完整暂存目录，再用同文件系统 rename 提交。
function migrateLegacy(paths, legacy) {
  const marker = path.join(paths.data, markerName);
  if (fs.existsSync(marker)) {
    const record = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (record.version !== 1) throw new Error("Unsupported desktop directory layout");
    return record;
  }
  if (fs.existsSync(paths.data) && fs.readdirSync(paths.data).length > 0) {
    throw new Error("Refusing to overwrite an existing desktop data directory: " + paths.data);
  }
  if (path.resolve(paths.data) === path.resolve(legacy)) throw new Error("Legacy and XDG data directories must differ");
  const exists = fs.existsSync(legacy);
  if (exists) assertBackendStopped(legacy);
  privateDirectory(path.dirname(paths.data));
  const staging = fs.mkdtempSync(path.join(path.dirname(paths.data), ".desktop-migrate-"));
  try {
    privateDirectory(path.join(staging, "electron"));
    privateDirectory(path.join(staging, "secrets"));
    if (exists) {
      const database = path.join(legacy, "application.db");
      if (fs.existsSync(database)) {
        const { DatabaseSync } = require("node:sqlite");
        const source = new DatabaseSync(database, { readOnly: true });
        try {
          source.exec("PRAGMA busy_timeout=5000");
          const check = source.prepare("PRAGMA quick_check").get();
          if (Object.values(check)[0] !== "ok") throw new Error("Legacy SQLite integrity check failed");
          // VACUUM INTO 使用一致读快照，包含 WAL 中已提交的数据，不直接复制活动数据库文件。
          source.prepare("VACUUM INTO ?").run(path.join(staging, "application.db"));
        } finally { source.close(); }
      }
      if (fs.existsSync(path.join(legacy, "objects"))) fs.cpSync(path.join(legacy, "objects"), path.join(staging, "objects"), { recursive: true, dereference: false });
      if (fs.existsSync(path.join(legacy, "jwt-secret"))) {
        const target = path.join(staging, "secrets", "jwt-secret");
        fs.copyFileSync(path.join(legacy, "jwt-secret"), target);
        fs.chmodSync(target, 0o600);
      }
      for (const name of fs.readdirSync(legacy)) {
        if (excluded.has(name) || name.startsWith(".backend-launch-")) continue;
        const source = path.join(legacy, name);
        if (fs.lstatSync(source).isSymbolicLink()) continue;
        fs.cpSync(source, path.join(staging, "electron", name), { recursive: true, dereference: false });
      }
      const oldLog = path.join(legacy, "backend.log");
      if (fs.existsSync(oldLog)) {
        privateDirectory(path.join(paths.state, "logs"));
        const target = path.join(paths.state, "logs", "backend-legacy.log");
        if (!fs.existsSync(target)) fs.copyFileSync(oldLog, target, fs.constants.COPYFILE_EXCL);
      }
    }
    const record = { version: 1, migratedFrom: exists ? legacy : null, createdAt: new Date().toISOString() };
    fs.writeFileSync(path.join(staging, markerName), JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
    if (fs.existsSync(paths.data)) fs.rmdirSync(paths.data);
    fs.renameSync(staging, paths.data);
    privateDirectory(paths.state);
    fs.writeFileSync(path.join(paths.state, "layout-migration.json"), JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
    return record;
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

module.exports = { migrateLegacy };
