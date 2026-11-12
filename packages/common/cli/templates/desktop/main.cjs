const { app, BrowserWindow, dialog, protocol, session, net, safeStorage } = require("electron");
const fs = require("node:fs/promises");
const syncFs = require("node:fs");
const path = require("node:path");
const { createProtocolHandler, startBackend } = require("./runtime.cjs");
const { startSidecars } = require("./sidecars.cjs");
const { resolvePaths, preparePaths, readPreferences } = require("./paths.cjs");
const { migrateLegacy } = require("./migration.cjs");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true } },
]);

const smoke = process.argv.includes("--desktop-smoke");
const smokeData = process.argv.find((value) => value.startsWith("--desktop-smoke-data="));
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, "staged");
// 构建期字段（appId / basePath / apiBase）来自打包时写出的 build-config.json；
// 它们由 ui/.env 解析而来，运行期不随配置接口变化。
const configuration = JSON.parse(syncFs.readFileSync(path.join(resources, "build-config.json"), "utf8"));
const legacyDirectory = app.getPath("userData");
let paths;
let backend;
let starting;
let sidecars = [];
let startingSidecars;
let window;
let stopping = false;
let ready = false;
let exitCode = 0;

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  try {
    const sidecarsRunning = sidecars.length > 0 ? sidecars : await startingSidecars?.catch(() => []);
    await Promise.all(sidecarsRunning.map((sidecar) => sidecar.stop()));
    const running = backend || await starting?.catch(() => null);
    await running?.stop();
  }
  catch (error) { console.error(error); exitCode = 1; }
  app.exit(exitCode);
}

function fail(error) {
  if (stopping) return;
  console.error(error);
  if (!smoke) dialog.showErrorBox("Application startup failed", error.message);
  void shutdown(1);
}

let ownsInstance = false;
try {
  if (smoke && !smokeData) throw new Error("Desktop smoke requires an isolated data directory");
  paths = resolvePaths(configuration.appId, { isolated: smoke ? smokeData.slice("--desktop-smoke-data=".length) : undefined });
  // 隔离测试不争用用户实例；升级先锁住旧版入口，确保迁移时旧后端已退出。
  if (smoke) {
    preparePaths(paths);
    app.setPath("userData", paths.profile);
  }
  if (app.requestSingleInstanceLock()) {
    if (!smoke) {
      migrateLegacy(paths, legacyDirectory);
      preparePaths(paths);
      app.releaseSingleInstanceLock();
      app.setPath("userData", paths.profile);
    }
    ownsInstance = smoke || app.requestSingleInstanceLock();
  }
  if (!ownsInstance) app.quit();
  else {
    app.setPath("sessionData", paths.profile);
    app.setPath("crashDumps", path.join(paths.state, "crashes"));
    app.setAppLogsPath(path.join(paths.state, "logs"));
    // 页面与 API 都由本地资源提供；关闭 HTTP 和 GPU 磁盘缓存，避免沙箱越界软链。
    app.commandLine.appendSwitch("disable-http-cache");
    app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
  }
} catch (error) { fail(error); }

if (ownsInstance) {
  app.on("second-instance", () => { window?.restore(); window?.focus(); });
  app.on("before-quit", (event) => { event.preventDefault(); void shutdown(); });
  app.on("window-all-closed", () => void shutdown());
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void shutdown(1));
  app.whenReady().then(async () => {
    starting = startBackend(resources, paths, (error) => {
      // Startup failures are handled by startBackend after it has reaped the child.
      if (ready && !stopping) fail(error);
    }, configuration.apiBase.replace(/\/$/, ""), smoke ? undefined : safeStorage);
    backend = await starting;
    ready = true;
    if (stopping) return;
    startingSidecars = startSidecars(resources, paths, (definition, error) => {
      console.error(`Sidecar ${definition.id} failure`, error);
      if (ready && !stopping && definition.required) fail(error);
    });
    sidecars = await startingSidecars;
    if (stopping) return;
    session.defaultSession.setCodeCachePath(path.join(paths.cache, "code"));
    protocol.handle("app", createProtocolHandler(path.join(resources, "renderer"), backend.origin, configuration, net.fetch, sidecars));
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    const preferences = readPreferences(paths);
    const sidecarArgument = sidecars.length > 0
      ? ["--code-studio-sidecars=" + Buffer.from(JSON.stringify(sidecars.map(({ id, route, origin }) => ({ id, route, origin })))).toString("base64url")]
      : [];
    window = new BrowserWindow({
      ...preferences.window, minWidth: 640, minHeight: 480, show: !smoke,
      webPreferences: {
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        preload: path.join(__dirname, "preload.cjs"), additionalArguments: sidecarArgument,
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, url) => {
      const target = new URL(url);
      if (target.protocol !== "app:" || target.host !== "desktop") event.preventDefault();
    });
    window.webContents.on("render-process-gone", (_event, details) => fail(new Error("Renderer exited: " + details.reason)));
    await window.loadURL("app://desktop" + configuration.basePath);
    if (smoke) {
      const loaded = await window.webContents.executeJavaScript(`new Promise((resolve) => {
        const deadline = Date.now() + 10000;
        const check = () => {
          if (document.readyState === 'complete' && document.body.innerText.trim().length > 0) return resolve(true);
          if (Date.now() > deadline) return resolve(false);
          setTimeout(check, 100);
        };
        check();
      })`);
      if (!loaded) throw new Error("Desktop renderer is blank");
      const database = await fs.open(path.join(paths.data, "application.db"), "r");
      try {
        const header = Buffer.alloc(16);
        await database.read(header, 0, 16, 0);
        if (header.toString() !== "SQLite format 3\0") throw new Error("Backend did not create a SQLite database");
      } finally { await database.close(); }
      await shutdown();
    }
  }).catch(fail);
}
