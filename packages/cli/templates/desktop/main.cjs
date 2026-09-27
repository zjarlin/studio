const { app, BrowserWindow, dialog, protocol, session, net } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createProtocolHandler, startBackend } = require("./runtime.cjs");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const smoke = process.argv.includes("--desktop-smoke");
const smokeData = process.argv.find((value) => value.startsWith("--desktop-smoke-data="));
if (smoke && smokeData) app.setPath("userData", smokeData.slice("--desktop-smoke-data=".length));
let backend;
let starting;
let window;
let stopping = false;
let ready = false;
let exitCode = 0;

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  try {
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

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { window?.restore(); window?.focus(); });
  app.on("before-quit", (event) => { event.preventDefault(); void shutdown(); });
  app.on("window-all-closed", () => void shutdown());
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void shutdown(1));
  app.whenReady().then(async () => {
    const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, "staged");
    const configuration = JSON.parse(await fs.readFile(path.join(resources, "app.config.json"), "utf8"));
    starting = startBackend(resources, app.getPath("userData"), (error) => {
      // Startup failures are handled by startBackend after it has reaped the child.
      if (ready && !stopping) fail(error);
    }, configuration.apiBase.replace(/\/$/, ""));
    backend = await starting;
    ready = true;
    if (stopping) return;
    protocol.handle("app", createProtocolHandler(path.join(resources, "renderer"), backend.origin, configuration, net.fetch));
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    window = new BrowserWindow({
      width: 1440, height: 900, show: !smoke,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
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
      const database = await fs.open(path.join(app.getPath("userData"), "application.db"), "r");
      try {
        const header = Buffer.alloc(16);
        await database.read(header, 0, 16, 0);
        if (header.toString() !== "SQLite format 3\0") throw new Error("Backend did not create a SQLite database");
      } finally { await database.close(); }
      await shutdown();
    }
  }).catch(fail);
}
