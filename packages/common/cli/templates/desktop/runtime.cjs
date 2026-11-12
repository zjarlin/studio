const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { persistentSecret } = require("./secrets.cjs");

function isHealthyStatus(body) {
  if (!body || typeof body !== "object") return false;
  if (Object.hasOwn(body, "code")) return body.code === 0 && body.data?.status === "UP";
  return body.status === "UP";
}

async function startBackend(resources, location, onFailure = () => {}, apiPrefix = "/admin-api", protection) {
  // 显式字符串目录保留给隔离验证器；桌面宿主始终传入完整目录布局。
  const dataDirectory = typeof location === "string" ? location : location.data;
  const logDirectory = typeof location === "string" ? location : path.join(location.state, "logs");
  const runtimeDirectory = typeof location === "string" ? location : location.runtime;
  const secretDirectory = typeof location === "string" ? location : path.join(location.data, "secrets");
  for (const directory of [dataDirectory, logDirectory, runtimeDirectory]) await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const executable = path.join(resources, "jre", "bin", process.platform === "win32" ? "java.exe" : "java");
  const logPath = path.join(logDirectory, "backend.log");
  const secret = await persistentSecret(secretDirectory, protection);
  const launchDirectory = await fs.mkdtemp(path.join(runtimeDirectory, ".backend-launch-"));
  const readyFile = path.join(launchDirectory, "ready.json");
  const launchId = randomBytes(16).toString("hex");
  const log = await fs.open(logPath, "a", 0o600);
  const environment = {
    ...process.env,
    KTOR_ENV: "prod", HOST: "127.0.0.1", PORT: "0", API_PREFIX: apiPrefix,
    SIDECAR_READY_FILE: readyFile, SIDECAR_LAUNCH_ID: launchId,
    DB_JDBC_URL: "jdbc:sqlite:" + path.join(dataDirectory, "application.db"),
    DB_USERNAME: "", DB_PASSWORD: "", JWT_SECRET: secret, STUDIO_ENABLED: "false",
    OBJECT_STORAGE_DIRECTORY: path.join(dataDirectory, "objects"),
  };
  // 宿主进程的 JVM 参数不传入内置后端。
  delete environment.JAVA_TOOL_OPTIONS;
  delete environment._JAVA_OPTIONS;
  delete environment.JDK_JAVA_OPTIONS;
  const child = spawn(executable, [
    "-jar", path.join(resources, "backend", "application.jar"),
    "-config=" + path.join(resources, "desktop.yaml"),
    "-host=127.0.0.1", "-port=0",
  ], { cwd: dataDirectory, env: environment, stdio: ["ignore", log.fd, log.fd], windowsHide: true });
  let failure;
  let stopping = false;
  const closed = new Promise((resolve) => {
    child.once("error", (error) => {
      failure = error;
      if (!stopping) onFailure(error);
    });
    child.once("exit", (code, signal) => {
      failure = new Error("Backend exited (" + (signal || code) + "). See " + logPath);
      if (!stopping) onFailure(failure);
    });
    child.once("close", resolve);
  });
  async function stop() {
    stopping = true;
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    const ended = await Promise.race([closed.then(() => true), delay(5000, false, { ref: false })]);
    if (!ended) {
      child.kill("SIGKILL");
      await closed;
    }
    await log.close();
    await fs.rm(launchDirectory, { recursive: true, force: true });
  }
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      let handshake;
      try {
        handshake = JSON.parse(await fs.readFile(readyFile, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await delay(100);
        continue;
      }
      if (handshake.version !== 1 || handshake.launchId !== launchId || handshake.pid !== child.pid ||
          !Number.isInteger(handshake.port) || handshake.port < 1 || handshake.port > 65535) {
        throw new Error("Invalid backend readiness handshake. See " + logPath);
      }
      const origin = "http://127.0.0.1:" + handshake.port;
      try {
        const response = await fetch(origin + "/actuator/health", { signal: AbortSignal.timeout(1500) });
        if (response.ok && isHealthyStatus(await response.json())) {
          if (failure) throw failure;
          return { origin, stop, logPath };
        }
      } catch (error) {
        if (failure) throw failure;
      }
      await delay(250);
    }
    throw new Error("Backend did not complete its readiness handshake and health check in 60 seconds. See " + logPath);
  } catch (error) {
    await stop();
    throw error;
  }
}

const contentTypes = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".wasm": "application/wasm",
};

function createProtocolHandler(renderer, backendOrigin, configuration, fetcher = fetch, sidecars = []) {
  const apiBase = configuration.apiBase.replace(/\/$/, "");
  const basePath = configuration.basePath;
  if (!/^\/(?!\/)/.test(apiBase) || apiBase.includes("?") || apiBase.includes("#")) {
    throw new Error("Desktop requires a relative API prefix in ui/.env 的 VITE_API_BASE");
  }
  if (!basePath.startsWith("/") || !basePath.endsWith("/") || basePath.startsWith("//")) {
    throw new Error("Desktop requires an absolute UI basePath starting with /");
  }
  return async (request) => {
    const url = new URL(request.url);
    if (url.protocol !== "app:" || url.host !== "desktop") return new Response(null, { status: 403 });
    const sidecar = sidecars
      .filter((candidate) => url.pathname === candidate.route || url.pathname.startsWith(candidate.route + "/"))
      .sort((left, right) => right.route.length - left.route.length)[0];
    if (sidecar) {
      const suffix = url.pathname.slice(sidecar.route.length);
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("origin");
      return fetcher(sidecar.origin + (suffix || "/") + url.search, {
        method: request.method, headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(),
        redirect: "manual",
      });
    }
    if (url.pathname === apiBase || url.pathname.startsWith(apiBase + "/")) {
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("origin");
      return fetcher(backendOrigin + url.pathname + url.search, {
        method: request.method, headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(),
        redirect: "manual", signal: AbortSignal.timeout(30_000),
      });
    }
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
    if (!url.pathname.startsWith(basePath)) return new Response(null, { status: 404 });
    let relative;
    try { relative = decodeURIComponent(url.pathname.slice(basePath.length)); }
    catch { return new Response(null, { status: 400 }); }
    if (relative.includes("\\") || relative.includes("\0") || relative.split("/").includes("..")) {
      return new Response(null, { status: 403 });
    }
    let file = path.resolve(renderer, relative || "index.html");
    if (!file.startsWith(path.resolve(renderer) + path.sep)) return new Response(null, { status: 403 });
    try {
      if (!(await fs.stat(file)).isFile()) return new Response(null, { status: 404 });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (path.extname(relative)) return new Response(null, { status: 404 });
      file = path.join(renderer, "index.html");
    }
    return new Response(request.method === "HEAD" ? null : await fs.readFile(file), {
      headers: {
        "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; frame-src 'self' http://127.0.0.1:*; object-src 'none'; base-uri 'self'",
      },
    });
  };
}

module.exports = { createProtocolHandler, startBackend, persistentSecret, isHealthyStatus };
