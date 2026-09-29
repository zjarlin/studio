const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { releaseOptions, verifyRelease, writeChecksums } = require("./release.cjs");

const directory = __dirname;
const appDirectory = path.dirname(directory);
const applicationId = path.basename(appDirectory);
const staged = path.join(directory, "staged");
const javaHome = process.env.JAVA_HOME;
const extension = process.platform === "win32" ? ".exe" : "";

function run(command, args, cwd = directory, timeout = 900_000) {
  const environment = { ...process.env };
  delete environment.NODE_OPTIONS;
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(command, args, { cwd, env: environment, stdio: "inherit", timeout });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + " failed: " + (result.signal || result.status));
}

function npm(args, cwd = directory) {
  if (process.platform === "win32") {
    run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "npm.cmd " + args.map((arg) => '"' + arg + '"').join(" ")], cwd);
  } else run("npm", args, cwd);
}

function buildRenderer(cwd) {
  const manifest = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8"));
  if (manifest.packageManager?.startsWith("pnpm@") || fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))) {
    const pnpm = (args) => {
      if (process.platform === "win32") {
        run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "corepack.cmd pnpm " + args.join(" ")], cwd);
      } else run("corepack", ["pnpm", ...args], cwd);
    };
    pnpm(["install", "--frozen-lockfile"]);
    pnpm(["run", "build"]);
    return;
  }
  npm(["ci"], cwd);
  npm(["run", "build"], cwd);
}

function installSidecarDependencies(directory) {
  if (!fs.existsSync(path.join(directory, "package.json"))) return;
  if (!fs.existsSync(path.join(directory, "package-lock.json"))) {
    throw new Error("Sidecar dependencies require package-lock.json in " + directory);
  }
  npm(["ci", "--omit=dev"], directory);
}

async function main() {
  const release = releaseOptions(process.platform);
  if (!applicationId.split(".").every((segment) => /^[a-z0-9][a-z0-9-]*$/.test(segment))) {
    throw new Error("Invalid application id");
  }
  let root = appDirectory;
  while (!fs.existsSync(path.join(root, "project.yaml"))) {
    const parent = path.dirname(root);
    if (parent === root) throw new Error("Cannot find workspace project.yaml");
    root = parent;
  }
  if (!javaHome || !fs.existsSync(path.join(javaHome, "jmods"))) {
    throw new Error("JAVA_HOME must point to a native JDK 21+ with jlink and jmods");
  }
  const java = spawnSync(path.join(javaHome, "bin/java" + extension), ["-XshowSettings:properties", "-version"], {
    encoding: "utf8", timeout: 10_000,
  });
  if (java.error || java.status !== 0) throw new Error("Cannot inspect JAVA_HOME/bin/java");
  const properties = java.stdout + java.stderr;
  const major = Number(properties.match(/(?:^|\n)\s*java\.specification\.version\s*=\s*(\d+)/)?.[1]);
  const architecture = properties.match(/(?:^|\n)\s*os\.arch\s*=\s*(\S+)/)?.[1];
  const nativeArchitecture = { aarch64: "arm64", arm64: "arm64", amd64: "x64", x86_64: "x64" }[architecture];
  if (!Number.isInteger(major) || major < 21 || nativeArchitecture !== process.arch) {
    throw new Error("JAVA_HOME must provide JDK 21+ matching the Node architecture (" + process.arch + ")");
  }
  const configuration = JSON.parse(fs.readFileSync(path.join(appDirectory, "ui/app.config.json"), "utf8"));
  require("./runtime.cjs").createProtocolHandler(".", "http://127.0.0.1", configuration);
  const kotlinArgs = ["package", "-m", applicationId, "-f", "executable-jar"];
  if (process.platform === "win32") {
    run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "kotlin.bat " + kotlinArgs.join(" ")], root);
  } else run("./kotlin", kotlinArgs, root);
  buildRenderer(path.join(appDirectory, "ui"));
  npm(["ci"]);

  const jarDirectory = path.join(root, "build/tasks/_" + applicationId + "_executableJarJvm");
  const jars = fs.readdirSync(jarDirectory).filter((name) => name.endsWith("-jvm-executable.jar"));
  if (jars.length !== 1) throw new Error("Expected exactly one executable JAR in " + jarDirectory);
  fs.rmSync(staged, { recursive: true, force: true });
  fs.mkdirSync(path.join(staged, "backend"), { recursive: true });
  fs.copyFileSync(path.join(jarDirectory, jars[0]), path.join(staged, "backend/application.jar"));
  fs.cpSync(path.join(appDirectory, "ui/dist"), path.join(staged, "renderer"), { recursive: true });
  fs.copyFileSync(path.join(appDirectory, "ui/app.config.json"), path.join(staged, "app.config.json"));
  fs.copyFileSync(path.join(directory, "desktop.yaml"), path.join(staged, "desktop.yaml"));
  const sidecarManifest = path.join(appDirectory, "sidecars.json");
  if (fs.existsSync(sidecarManifest)) fs.copyFileSync(sidecarManifest, path.join(staged, "sidecars.json"));
  const sidecarResources = path.join(appDirectory, "sidecars");
  if (fs.existsSync(sidecarResources)) {
    installSidecarDependencies(sidecarResources);
    fs.cpSync(sidecarResources, path.join(staged, "sidecars"), { recursive: true });
  }
  run(path.join(javaHome, "bin/jlink" + extension), [
    "--module-path", path.join(javaHome, "jmods"), "--add-modules", "ALL-MODULE-PATH",
    "--strip-debug", "--no-header-files", "--no-man-pages", "--compress=2",
    "--output", path.join(staged, "jre"),
  ]);

  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  const revision = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  if (revision.status !== 0) throw new Error("Cannot resolve source revision");
  fs.writeFileSync(path.join(staged, "build-info.json"), JSON.stringify({
    version: manifest.version, revision: revision.stdout.trim(), platform: process.platform,
    architecture: process.arch, buildMode: release.mode,
  }, null, 2) + "\n");

  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-smoke-"));
  try {
    // Fail before packaging if selected features cannot boot with SQLite.
    npm(["run", "smoke", "--", "--desktop-smoke-data=" + dataDirectory]);
    fs.rmSync(dataDirectory, { recursive: true, force: true });
    fs.mkdirSync(dataDirectory);
    fs.rmSync(path.join(directory, "dist"), { recursive: true, force: true });
    npm(["run", "dist", "--", ...release.args]);
    const product = manifest.build.productName;
    const binary = process.platform === "darwin"
      ? path.join(directory, "dist", process.arch === "arm64" ? "mac-arm64" : "mac", product + ".app/Contents/MacOS", product)
      : process.platform === "win32"
        ? path.join(directory, "dist/win-unpacked", product + ".exe")
        : path.join(directory, "dist", process.arch === "arm64" ? "linux-arm64-unpacked" : "linux-unpacked", manifest.name);
    run(binary, ["--desktop-smoke", "--desktop-smoke-data=" + dataDirectory], directory, 120_000);
    if (process.platform === "linux") {
      const installers = fs.readdirSync(path.join(directory, "dist")).filter((name) => name.endsWith(".AppImage"));
      if (installers.length !== 1) throw new Error("Expected exactly one AppImage");
      run(path.join(directory, "dist", installers[0]), [
        "--appimage-extract-and-run", "--desktop-smoke", "--desktop-smoke-data=" + dataDirectory,
      ], directory, 120_000);
    }
    if (release.mode === "release") verifyRelease(process.platform, binary, path.join(directory, "dist"), run);
    await writeChecksums(path.join(directory, "dist"));
    fs.copyFileSync(path.join(staged, "build-info.json"), path.join(directory, "dist/build-info.json"));
  } catch (error) {
    console.error("Smoke-test data retained at " + dataDirectory + "; backend log: " + path.join(dataDirectory, "state/logs/backend.log"));
    throw error;
  }
  fs.rmSync(dataDirectory, { recursive: true, force: true });
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
