const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const SIDE_CAR_ENVIRONMENT_ALLOWLIST = new Set([
  "PATH", "HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR", "SystemRoot", "ComSpec", "PATHEXT",
]);

function sidecarManifestPath(resources) {
  return path.join(resources, "sidecars.json");
}

async function readSidecarManifest(resources) {
  const file = sidecarManifestPath(resources);
  let source;
  try {
    source = await fs.readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let manifest;
  try {
    manifest = JSON.parse(source);
  } catch (error) {
    throw new Error("Invalid sidecars.json: " + error.message);
  }
  const entries = Array.isArray(manifest) ? manifest : manifest.sidecars;
  if (!Array.isArray(entries)) throw new Error("sidecars.json must be an array or { sidecars: [] }");
  const seen = new Set();
  return entries.map((entry, index) => normalizeSidecar(entry, index, seen));
}

function normalizeSidecar(entry, index, seen) {
  if (!entry || typeof entry !== "object") throw new Error(`sidecars[${index}] must be an object`);
  const id = normalizeId(entry.id, index, seen);
  if (typeof entry.command !== "string" || entry.command.trim().length === 0) {
    throw new Error(`sidecar ${id} command is required`);
  }
  const args = entry.args ?? [];
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
    throw new Error(`sidecar ${id} args must be an array of strings`);
  }
  const environment = entry.environment ?? {};
  if (!environment || typeof environment !== "object" || Array.isArray(environment) ||
      Object.entries(environment).some(([key, value]) => typeof key !== "string" || typeof value !== "string")) {
    throw new Error(`sidecar ${id} environment must be a string map`);
  }
  const healthPath = entry.healthPath ?? "/";
  if (typeof healthPath !== "string" || !healthPath.startsWith("/")) {
    throw new Error(`sidecar ${id} healthPath must be an absolute path`);
  }
  const route = entry.route ?? `/sidecar/${id}`;
  if (typeof route !== "string" || !/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(route) || route.startsWith("//")) {
    throw new Error(`sidecar ${id} route must be a safe absolute path`);
  }
  const timeoutMillis = entry.timeoutMillis ?? 60_000;
  if (!Number.isInteger(timeoutMillis) || timeoutMillis < 1000 || timeoutMillis > 600_000) {
    throw new Error(`sidecar ${id} timeoutMillis must be between 1000 and 600000`);
  }
  return {
    id,
    command: entry.command,
    args,
    cwd: typeof entry.cwd === "string" && entry.cwd.length > 0 ? entry.cwd : undefined,
    environment,
    healthPath,
    route,
    timeoutMillis,
    required: entry.required === true,
  };
}

function normalizeId(value, index, seen) {
  if (typeof value !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error(`sidecars[${index}] id must be a lower-case stable identifier`);
  }
  if (seen.has(value)) throw new Error(`Duplicate sidecar id: ${value}`);
  seen.add(value);
  return value;
}

function allocateLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : undefined;
      server.close((error) => {
        if (error) reject(error);
        else if (!Number.isInteger(port)) reject(new Error("Cannot allocate sidecar port"));
        else resolve(port);
      });
    });
  });
}

function resolveCommand(command, resources) {
  if (path.isAbsolute(command)) return command;
  if (!command.includes("/") && !command.includes("\\")) return command;
  return path.resolve(path.join(resources, command));
}

function sidecarEnvironment(definition, port, resources, dataDirectory) {
  const environment = {};
  for (const key of SIDE_CAR_ENVIRONMENT_ALLOWLIST) {
    if (process.env[key] !== undefined) environment[key] = process.env[key];
  }
  return {
    ...environment,
    ...definition.environment,
    SIDECAR_ID: definition.id,
    SIDECAR_PORT: String(port),
    SIDECAR_DATA_DIRECTORY: path.join(dataDirectory, definition.id),
    SIDECAR_RESOURCE_DIRECTORY: resources,
    HOST: "127.0.0.1",
    PORT: String(port),
  };
}

function expandPlaceholders(value, environment) {
  return value.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (match, name) => {
    if (!(name in environment)) throw new Error(`sidecar placeholder ${name} is not available`);
    return environment[name];
  });
}

async function startSidecar(definition, options) {
  const resources = options.resources;
  const dataDirectory = options.dataDirectory;
  const logDirectory = options.logDirectory;
  const runtimeDirectory = options.runtimeDirectory;
  const port = await allocateLoopbackPort();
  const command = resolveCommand(definition.command, resources);
  const cwd = definition.cwd
    ? path.resolve(path.join(resources, definition.cwd))
    : resources;
  const serviceDirectory = path.join(dataDirectory, definition.id);
  await fs.mkdir(serviceDirectory, { recursive: true, mode: 0o700 });
  await fs.mkdir(runtimeDirectory, { recursive: true, mode: 0o700 });
  const logPath = path.join(logDirectory, "sidecar-" + definition.id + ".log");
  const log = await fs.open(logPath, "a", 0o600);
  const environment = sidecarEnvironment(definition, port, resources, dataDirectory);
  const args = definition.args.map((argument) => expandPlaceholders(argument, environment));
  await fs.mkdir(path.dirname(path.join(dataDirectory, definition.id, ".keep")), { recursive: true, mode: 0o700 });
  const child = spawn(command, args, {
    cwd,
    env: environment,
    stdio: ["ignore", log.fd, log.fd],
    windowsHide: true,
  });
  let failure;
  let stopping = false;
  const closed = new Promise((resolve) => {
    child.once("error", (error) => {
      failure = error;
      options.onFailure?.(definition, error);
    });
    child.once("exit", (code, signal) => {
      failure = new Error(`Sidecar ${definition.id} exited (${signal || code})`);
      if (!stopping) options.onFailure?.(definition, failure);
    });
    child.once("close", resolve);
  });
  async function stop() {
    if (stopping) return;
    stopping = true;
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    const ended = await Promise.race([closed.then(() => true), delay(5000, false, { ref: false })]);
    if (!ended) {
      child.kill("SIGKILL");
      await closed;
    }
    await log.close();
  }
  const origin = "http://127.0.0.1:" + port;
  try {
    const deadline = Date.now() + definition.timeoutMillis;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      try {
        const response = await fetch(origin + definition.healthPath, {
          redirect: "manual",
          signal: AbortSignal.timeout(1500),
        });
        if (response.status < 500) {
          return { id: definition.id, origin, route: definition.route, command, port, logPath, stop };
        }
      } catch (error) {
        if (failure) throw failure;
      }
      await delay(250);
    }
    throw new Error(`Sidecar ${definition.id} did not become healthy in ${definition.timeoutMillis}ms. See ${logPath}`);
  } catch (error) {
    await stop();
    if (definition.required) throw error;
    return undefined;
  }
}

async function startSidecars(resources, location, onFailure = () => {}) {
  const definitions = await readSidecarManifest(resources);
  if (definitions.length === 0) return [];
  const dataDirectory = typeof location === "string" ? location : location.data;
  const logDirectory = typeof location === "string" ? location : path.join(location.state, "logs");
  const runtimeDirectory = typeof location === "string" ? location : location.runtime;
  await fs.mkdir(logDirectory, { recursive: true, mode: 0o700 });
  const running = [];
  try {
    for (const definition of definitions) {
      const sidecar = await startSidecar(definition, {
        resources, dataDirectory, logDirectory, runtimeDirectory, onFailure,
      });
      if (sidecar) running.push(sidecar);
    }
    return running;
  } catch (error) {
    await Promise.all(running.map((sidecar) => sidecar.stop()));
    throw error;
  }
}

module.exports = { readSidecarManifest, startSidecars, allocateLoopbackPort };
