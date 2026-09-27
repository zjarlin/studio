const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function resolvePaths(applicationId, { env = process.env, platform = process.platform, home = os.homedir(), temporary = os.tmpdir(), isolated } = {}) {
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(applicationId) || applicationId.includes("..")) throw new Error("Invalid desktop application id");
  if (isolated) {
    if (!path.isAbsolute(isolated)) throw new Error("Desktop smoke directory must be absolute");
    return { config: path.join(isolated, "config"), data: isolated, state: path.join(isolated, "state"), cache: path.join(isolated, "cache"), runtime: path.join(isolated, "runtime"), profile: path.join(isolated, "electron") };
  }
  const namespace = ["code-studio", "desktop", applicationId];
  const absolute = (value) => value && path.isAbsolute(value) ? value : undefined;
  const windows = path.join(absolute(env.LOCALAPPDATA) || path.join(home, "AppData", "Local"), ...namespace);
  const directory = (key, fallback, kind) => platform === "win32"
    ? path.join(windows, kind)
    : path.join(absolute(env[key]) || path.join(home, fallback), ...namespace);
  const data = directory("XDG_DATA_HOME", ".local/share", "data");
  let runtimeBase = platform === "win32" ? undefined : absolute(env.XDG_RUNTIME_DIR);
  if (runtimeBase) {
    try {
      const stat = fs.lstatSync(runtimeBase);
      if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700) runtimeBase = undefined;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      runtimeBase = undefined;
    }
  }
  if (!runtimeBase) {
    runtimeBase = path.join(temporary, "code-studio-runtime-" + (process.getuid?.() ?? os.userInfo().username));
    privateDirectory(runtimeBase);
  }
  return {
    config: directory("XDG_CONFIG_HOME", ".config", "config"), data,
    state: directory("XDG_STATE_HOME", ".local/state", "state"),
    cache: directory("XDG_CACHE_HOME", ".cache", "cache"),
    runtime: path.join(runtimeBase, ...namespace), profile: path.join(data, "electron"),
  };
}

function privateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error("Desktop directory must be owned by the current user and cannot be a symlink: " + directory);
  }
  if (process.platform !== "win32") fs.chmodSync(directory, 0o700);
}

function preparePaths(paths) {
  for (const directory of Object.values(paths)) privateDirectory(directory);
  for (const directory of [path.join(paths.state, "logs"), path.join(paths.state, "crashes"), path.join(paths.data, "secrets")]) privateDirectory(directory);
  privateDirectory(path.join(paths.cache, "code"));
}

function readPreferences(paths) {
  const file = path.join(paths.config, "settings.json");
  let settings;
  try { settings = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    settings = { window: { width: 1440, height: 900 } };
    fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  }
  if (!Number.isInteger(settings.window?.width) || !Number.isInteger(settings.window?.height) ||
      settings.window.width < 640 || settings.window.width > 10000 || settings.window.height < 480 || settings.window.height > 10000) {
    throw new Error("Invalid desktop window settings: " + file);
  }
  return settings;
}

module.exports = { resolvePaths, privateDirectory, preparePaths, readPreferences };
