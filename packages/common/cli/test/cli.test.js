import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { PLATFORM_ARTIFACTS } from "../src/infrastructure.js";
import { readContributors } from "../src/workspace.js";

const PACKAGE_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PACKAGE_VERSION = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8")).version;
const REPOSITORY_ROOT = path.resolve(PACKAGE_ROOT, "../../..");
const CLI = path.join(PACKAGE_ROOT, "bin", "code-studio.js");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const GIT_ENV = {
  ...process.env,
  CODE_STUDIO_LAYOUT: "legacy",
  GIT_AUTHOR_NAME: "Code Studio Test",
  GIT_AUTHOR_EMAIL: "code-studio@example.invalid",
  GIT_COMMITTER_NAME: "Code Studio Test",
  GIT_COMMITTER_EMAIL: "code-studio@example.invalid",
  GIT_ALLOW_PROTOCOL: "file",
};
delete GIT_ENV.CODE_STUDIO_STUDIO_REPOSITORY_URL;
delete GIT_ENV.CODE_STUDIO_REPOSITORY_URL;
const EXPECTED_PLATFORM_ARTIFACTS = [
  "cache",
  "core",
  "crud",
  "crypto",
  "dictionary-translation",
  "inject",
  "lowcode",
  "object-storage",
  "object-storage-minio",
  "object-storage-postgresql",
  "persistence",
  "plugin",
  "starter-banner",
  "starter-business-controller",
  "starter-cache",
  "starter-captcha",
  "starter-core",
  "starter-curllog",
  "starter-database",
  "starter-object-storage",
  "starter-openapi",
  "starter-scheduled-jobs",
  "starter-security",
  "starter-studio",
  "starter-web",
  "system-agent",
  "system-area",
  "system-audit-model",
  "system-file",
  "system-foundation",
  "system-logger",
  "system-mail",
  "system-message",
  "system-oauth2",
  "system-sms",
  "system-tenant",
  "system-user",
  "tool-str",
  "web",
];
const EXPECTED_CONTRIBUTOR_IDS = [
  "system-agent",
  "system-area",
  "system-audit-model",
  "system-file",
  "system-foundation",
  "system-logger",
  "system-mail",
  "system-message",
  "system-oauth2",
  "system-sms",
  "system-tenant",
  "system-user",
];
const EXPECTED_SOURCE_RUNTIME_CONTRIBUTOR_IDS = ["system-file", "system-foundation", "system-logger", "system-message", "system-tenant", "system-user"];

test("Kotlin wrapper retries downloads with legacy curl", () => {
  const wrapper = readFileSync(path.join(REPOSITORY_ROOT, "kotlin"), "utf8");

  assert.match(wrapper, /while ! curl /);
  assert.match(wrapper, /--continue-at -/);
  assert.match(wrapper, /temp_file="\$cache_dir\/download-\$\{short_sha\}\.bin"/);
  assert.doesNotMatch(wrapper, /rm -f "\$temp_file"\s*if command -v curl/);
  assert.match(wrapper, /curl_attempt.*-ge 20/);
  assert.doesNotMatch(wrapper, /--retry-all-errors/);
});

function temporaryDirectory(name) {
  return mkdtempSync(path.join(tmpdir(), `code-studio-${name}-`));
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" }).trim();
}

function createStudioRepository() {
  const repository = temporaryDirectory("repository");
  git(repository, "init", "-q", "-b", "main");
  writeFileSync(path.join(repository, "README.md"), "# code-studio fixture\n");
  mkdirSync(path.join(repository, "modules"));
  mkdirSync(path.join(repository, "build-tools"));
  cpSync(PACKAGE_ROOT, path.join(repository, "packages", "common", "cli"), {
    recursive: true,
    filter: (source) => path.basename(source) !== "node_modules",
  });
  const userSeed = "lib/system/user/src/main/resources/db/migration/V20260702_170700__system_user_initial_data.sql";
  mkdirSync(path.dirname(path.join(repository, userSeed)), { recursive: true });
  cpSync(path.join(REPOSITORY_ROOT, userSeed), path.join(repository, userSeed));
  const targetProfile = ".code-studio/target-profile.json";
  mkdirSync(path.dirname(path.join(repository, targetProfile)), { recursive: true });
  cpSync(path.join(REPOSITORY_ROOT, targetProfile), path.join(repository, targetProfile));
  writeFileSync(path.join(repository, "libs.versions.toml"), readFileSync(path.join(REPOSITORY_ROOT, "libs.versions.toml")));
  const wrapper = path.join(repository, "kotlin");
  writeFileSync(wrapper, readFileSync(path.join(REPOSITORY_ROOT, "kotlin")));
  chmodSync(wrapper, 0o755);
  cpSync(path.join(REPOSITORY_ROOT, "kotlin.bat"), path.join(repository, "kotlin.bat"));
  git(repository, "add", ".");
  git(repository, "commit", "-m", "fixture");
  git(repository, "tag", "v0.1.3");
  return repository;
}

function writeSourceRuntimeContributors(workspace) {
  const locations = {};
  for (const { contributor } of PLATFORM_ARTIFACTS.libraries.filter((library) => library.contributor)) {
    const relativeDirectory = `studio/lib/system/${contributor.id.slice("system-".length)}`;
    const directory = path.join(workspace, relativeDirectory);
    const manifest = path.join(directory, "src/main/resources/META-INF/code-studio/contributor.json");
    const migrations = path.join(directory, "src/main/lowcode-metadata/db/studio/migration");
    mkdirSync(path.dirname(manifest), { recursive: true });
    mkdirSync(migrations, { recursive: true });
    writeFileSync(manifest, JSON.stringify({
      formatVersion: 1,
      ...contributor,
      migrationLocation: `classpath:db/studio/metadata/${contributor.id}`,
    }));
    writeFileSync(path.join(directory, "module.yaml"), "product: jvm/lib\n");
    locations[contributor.id] = relativeDirectory;
  }
  return locations;
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env: GIT_ENV,
    encoding: "utf8",
  });
}

function assertSuccess(result) {
  assert.equal(result.status, 0, result.stderr);
}

test("infrastructure manifest covers every reusable platform artifact", () => {
  const artifacts = PLATFORM_ARTIFACTS.libraries.map(({ artifact }) => artifact);
  const contributors = PLATFORM_ARTIFACTS.libraries
    .map(({ contributor }) => contributor?.id)
    .filter(Boolean);
  assert.deepEqual(artifacts.toSorted(), EXPECTED_PLATFORM_ARTIFACTS);
  assert.deepEqual(contributors.toSorted(), EXPECTED_CONTRIBUTOR_IDS);

  const artifactSet = new Set(artifacts);
  for (const library of PLATFORM_ARTIFACTS.libraries) {
    assert.equal(library.alias, `addzero-${library.artifact}`);
    assert.equal(library.module, `site.addzero:${library.artifact}`);
    for (const dependency of library.dependencies) {
      assert.equal(artifactSet.has(dependency), true, `${library.artifact} requires unknown artifact ${dependency}`);
    }
  }
});

test("source contributors include Studio-internal libraries", () => {
  const workspace = temporaryDirectory("studio-contributors");
  const contributorDirectory = path.join(
    workspace,
    "studio",
    "lib",
    "system",
    "user",
    "src",
    "main",
    "resources",
    "META-INF",
    "code-studio",
  );
  mkdirSync(contributorDirectory, { recursive: true });
  const migrationDirectory = path.join(
    workspace,
    "studio",
    "lib",
    "system",
    "user",
    "src",
    "main",
    "lowcode-metadata",
    "db",
    "studio",
    "migration",
  );
  mkdirSync(migrationDirectory, { recursive: true });
  writeFileSync(
    path.join(contributorDirectory, "contributor.json"),
    JSON.stringify({
      formatVersion: 1,
      id: "system-user",
      migrationLocation: "classpath:db/studio/metadata/system-user",
      requires: [],
    }),
  );

  assert.deepEqual(readContributors(workspace).map(({ id }) => id), ["system-user"]);
});

test("npm tarball preserves the executable and root Apache license", () => {
  const packageLicense = readFileSync(path.join(PACKAGE_ROOT, "LICENSE"), "utf8");
  const rootLicense = readFileSync(path.resolve(PACKAGE_ROOT, "../../..", "LICENSE"), "utf8");
  assert.equal(packageLicense, rootLicense);
  const packageManifest = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"));
  assert.deepEqual(packageManifest.bin, { "code-studio": "bin/code-studio.js" });

  const result = spawnSync(NPM, ["pack", "--dry-run", "--json"], {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
  });
  assertSuccess(result);
  const [manifest] = JSON.parse(result.stdout);
  assert.equal(manifest.files.some((file) => file.path === "LICENSE"), true);
  assert.equal(manifest.files.some((file) => file.path === "bootstrap/launcher.js"), true);
  assert.equal(manifest.files.some((file) => file.path.startsWith("templates/") || file.path.startsWith("src/") || file.path === "bin/runtime.js"), false);
  const executable = manifest.files.find((file) => file.path === "bin/code-studio.js");
  assert.notEqual(executable, undefined);
  assert.notEqual(executable.mode & 0o111, 0);

  const publish = spawnSync(NPM, ["publish", "--dry-run", "--json"], {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
  });
  assertSuccess(publish);
  assert.doesNotMatch(publish.stderr, /script name .* was invalid and removed/);
});

test("installed CLI uses hoisted runtime dependencies without bootstrapping", () => {
  const installation = temporaryDirectory("installed");
  const installedPackage = path.join(installation, "node_modules", "code-studio");
  cpSync(PACKAGE_ROOT, installedPackage, {
    recursive: true,
    filter: (source) => !["node_modules", "package-lock.json"].includes(path.basename(source)),
  });

  const runtimePackages = {
    bcryptjs: "export async function hash() { throw new Error('unused test stub'); }\n",
    "smol-toml": "export function parse() { return {}; }\n",
    yaml: "export function isSeq() { return false; }\nexport function parseDocument() {}\n",
  };
  for (const [name, source] of Object.entries(runtimePackages)) {
    const packageDirectory = path.join(installation, "node_modules", name);
    mkdirSync(packageDirectory, { recursive: true });
    writeFileSync(path.join(packageDirectory, "package.json"), JSON.stringify({
      name,
      version: "0.0.0",
      type: "module",
      exports: "./index.js",
    }));
    writeFileSync(path.join(packageDirectory, "index.js"), source);
  }

  const result = spawnSync(
    process.execPath,
    [path.join(installedPackage, "bin", "code-studio.js"), "--help"],
    { cwd: installation, env: GIT_ENV, encoding: "utf8" },
  );

  assertSuccess(result);
  assert.match(result.stdout, /Usage: code-studio/);
  assert.equal(existsSync(path.join(installedPackage, "node_modules")), false);
});

test("installed CLI bootstraps when an old dependency directory is missing bcryptjs", { skip: process.platform === "win32" }, (t) => {
  const installation = temporaryDirectory("old-runtime");
  t.after(() => rmSync(installation, { recursive: true, force: true }));
  const installedPackage = path.join(installation, "node_modules", "code-studio");
  cpSync(PACKAGE_ROOT, installedPackage, {
    recursive: true,
    filter: (source) => !["node_modules", "package-lock.json"].includes(path.basename(source)),
  });
  const runtimePackages = {
    "smol-toml": "export function parse() { return {}; }\n",
    yaml: "export function isSeq() { return false; }\nexport function parseDocument() {}\n",
  };
  for (const [name, source] of Object.entries(runtimePackages)) {
    const directory = path.join(installedPackage, "node_modules", name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, "package.json"), JSON.stringify({
      name, version: "0.0.0", type: "module", exports: "./index.js",
    }));
    writeFileSync(path.join(directory, "index.js"), source);
  }

  const executableDirectory = path.join(installation, "bin");
  mkdirSync(executableDirectory);
  const npm = path.join(executableDirectory, "npm");
  writeFileSync(npm, `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
fs.writeFileSync("npm-invocation.json", JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));
const directory = path.join("node_modules", "bcryptjs");
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({
  name: "bcryptjs", version: "0.0.0", type: "module", exports: "./index.js",
}));
fs.writeFileSync(path.join(directory, "index.js"), "export async function hash() { throw new Error('unused test stub'); }\\n");
`);
  chmodSync(npm, 0o755);

  const result = spawnSync(
    process.execPath,
    [path.join(installedPackage, "bin", "code-studio.js"), "--help"],
    {
      cwd: installation,
      env: { ...GIT_ENV, PATH: `${executableDirectory}${path.delimiter}${GIT_ENV.PATH ?? ""}` },
      encoding: "utf8",
    },
  );

  assertSuccess(result);
  assert.match(result.stdout, /Usage: code-studio/);
  const invocation = JSON.parse(readFileSync(path.join(installedPackage, "npm-invocation.json"), "utf8"));
  assert.deepEqual(invocation, {
    cwd: realpathSync(installedPackage),
    args: ["ci", "--omit=dev", "--ignore-scripts"],
  });
});

test("init preserves existing YAML and is idempotent", () => {
  const workspace = temporaryDirectory("init");
  const repository = createStudioRepository();
  writeFileSync(path.join(workspace, "project.yaml"), "# keep this comment\nmodules:\n  - ./apps/*\n  - ./lib/*/*\nplugins:\n  - ./tools/existing\ncustom:\n  mode: preserved\n");
  writeFileSync(path.join(workspace, ".gitignore"), "build/\n");
  git(workspace, "init", "-q", "-b", "main");

  const first = run(workspace, "init", "--yes", "--repo", repository);
  assertSuccess(first);
  const firstProject = readFileSync(path.join(workspace, "project.yaml"), "utf8");
  const firstIgnore = readFileSync(path.join(workspace, ".gitignore"), "utf8");
  const createApplicationRunFile = path.join(workspace, ".run", "Code Studio - Create Application.run.xml");
  const createApplicationRun = readFileSync(createApplicationRunFile, "utf8");
  const localFile = path.join(workspace, ".code-studio", "local.yaml");
  const targetProfileFile = path.join(workspace, ".code-studio", "target-profile.json");
  const platformProfile = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, ".code-studio", "target-profile.json"), "utf8"));
  assert.deepEqual(JSON.parse(readFileSync(targetProfileFile, "utf8")), platformProfile);
  assert.match(platformProfile.symbols["runtime.lowcode-package"], /^[a-z][\w.]+$/);
  writeFileSync(targetProfileFile, JSON.stringify({ id: "default", symbols: {}, capabilities: [] }));
  const customizedLocal = `${readFileSync(localFile, "utf8")}custom: preserved\n`;
  const controllerTemplate = path.join(workspace, ".code-studio", "templates", "controller.kt.tpl");
  const customizedControllerTemplate = `${readFileSync(controllerTemplate, "utf8")}\n// preserved\n`;
  assert.match(customizedLocal, /DB_JDBC_URL/);
  assert.match(customizedLocal, /DB_USERNAME/);
  assert.match(customizedLocal, /DB_PASSWORD/);
  writeFileSync(localFile, customizedLocal);
  writeFileSync(controllerTemplate, customizedControllerTemplate);

  const second = run(workspace, "init", "--yes", "--repo", repository);
  assertSuccess(second);
  assert.equal(readFileSync(path.join(workspace, "project.yaml"), "utf8"), firstProject);
  assert.equal(readFileSync(path.join(workspace, ".gitignore"), "utf8"), firstIgnore);
  assert.equal(readFileSync(localFile, "utf8"), customizedLocal);
  assert.equal(readFileSync(controllerTemplate, "utf8"), customizedControllerTemplate);
  for (const fileName of ["service-implementation.kt.tpl", "service.kt.tpl", "scheduled-job.kt.tpl"]) {
    assert.equal(
      readFileSync(path.join(workspace, ".code-studio", "templates", fileName), "utf8"),
      readFileSync(path.join(workspace, "studio", "packages", "common", "cli", "templates", fileName), "utf8"),
    );
  }
  assert.equal(readFileSync(createApplicationRunFile, "utf8"), createApplicationRun);
  assert.deepEqual(JSON.parse(readFileSync(targetProfileFile, "utf8")), platformProfile);
  assert.deepEqual(JSON.parse(readFileSync(path.join(workspace, ".code-studio", "infrastructure.json"), "utf8")), {
    formatVersion: 1,
    mode: "source",
  });
  assert.match(firstProject, /# keep this comment/);
  const project = parse(firstProject);
  assert.deepEqual(project.custom, { mode: "preserved" });
  assert.deepEqual(project.plugins, [
    "./tools/existing",
    "./studio/build-tools/source-generation",
    "./studio/build-tools/dto-analysis",
  ]);
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8")),
    { formatVersion: 1, contributors: {} },
  );
  assert.equal(project.modules.filter((entry) => entry === "./studio/lib/biz/*").length, 1);
  assert.equal(project.modules.filter((entry) => entry === "./studio/lib/common/*/*").length, 1);
  assert.equal(project.modules.filter((entry) => entry === "./studio/lib/system/*").length, 1);
  assert.equal(project.modules.filter((entry) => entry === "./studio/lib/biz/iot/*").length, 1);
  assert.equal(project.modules.filter((entry) => entry === "./studio/build-tools/*").length, 1);
  assert.equal(project.modules.includes("./lib/*"), false);
  // 构建产物与依赖目录必须在首次 `git add` 前就被忽略，否则新仓库会把 build/ 与 node_modules 装进去。
  assert.equal(
    firstIgnore,
    "build/\n.code-studio/local.yaml\n.gradle/\n.idea/\n*.iml\n**/build/\n**/node_modules/\n**/dist/\n*.log\n",
  );
  assert.equal(readFileSync(path.join(workspace, "libs.versions.toml"), "utf8"), readFileSync(path.join(REPOSITORY_ROOT, "libs.versions.toml"), "utf8"));
  // 工具链入口只保留 studio/kotlin 一份：仓库根不再复制 kotlin/kotlin.bat。
  assert.equal(existsSync(path.join(workspace, "kotlin")), false);
  assert.equal(existsSync(path.join(workspace, "kotlin.bat")), false);
  assert.equal(readFileSync(path.join(workspace, "studio", "kotlin"), "utf8"), readFileSync(path.join(REPOSITORY_ROOT, "kotlin"), "utf8"));
  assert.notEqual(readFileSync(createApplicationRunFile, "utf8").match(/NodeJSConfigurationType/), null);
  assert.notEqual(readFileSync(createApplicationRunFile, "utf8").match(/studio\/packages\/common\/cli\/bin\/code-studio\.js/), null);
  assert.notEqual(readFileSync(createApplicationRunFile, "utf8").match(/\$Prompt:应用模块名:my-app\$/), null);
  assert.equal(git(path.join(workspace, "studio"), "remote", "get-url", "origin"), repository);
  // studio 必须是 git submodule：只写进 .gitignore 的话，流水线 checkout 后根本没有 studio/。
  assert.match(git(workspace, "ls-files", "--stage", "--", "studio"), /^160000 /);
  assert.equal(
    readFileSync(path.join(workspace, ".gitmodules"), "utf8"),
    `[submodule "studio"]\n\tpath = studio\n\turl = ${repository}\n`,
  );
  const studioCliModules = path.join(workspace, "studio", "packages", "common", "cli", "node_modules");
  assert.equal(existsSync(path.join(studioCliModules, "yaml", "package.json")), false);
  const lazyBootstrap = spawnSync(
    process.execPath,
    [path.join(workspace, "studio", "packages", "common", "cli", "bin", "code-studio.js"), "--version"],
    { cwd: workspace, env: GIT_ENV, encoding: "utf8" },
  );
  assertSuccess(lazyBootstrap);
  assert.equal(lazyBootstrap.stdout.trim().split(/\r?\n/).at(-1), PACKAGE_VERSION);
  assert.equal(existsSync(path.join(studioCliModules, "yaml", "package.json")), true);

  const customProfile = `${JSON.stringify({ ...platformProfile, id: "custom-host", symbols: { ...platformProfile.symbols, "runtime.lowcode-package": "example.application.lowcode" } }, null, 4)}\n`;
  writeFileSync(targetProfileFile, customProfile);
  assertSuccess(run(workspace, "init", "--yes", "--repo", repository));
  assert.equal(readFileSync(targetProfileFile, "utf8"), customProfile);

  assertSuccess(run(workspace, "add", "library", "identity/users"));
  const updatedProject = parse(readFileSync(path.join(workspace, "project.yaml"), "utf8"));
  assert.equal(updatedProject.modules.includes("./lib/identity/users"), false);
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8")),
    { formatVersion: 1, contributors: { "identity.users": "lib/identity/users" } },
  );
});

test("repository initialization requires a URL before creating files", () => {
  const parent = temporaryDirectory("missing-repository");
  const workspace = path.join(parent, "workspace");
  const result = run(parent, "init", workspace, "--yes");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /repository is required.*--studio-repo/);
  assert.equal(existsSync(workspace), false);
});

test("upgrade follows the current origin and reloads the initializer from a detached checkout", () => {
  const workspace = temporaryDirectory("upgrade");
  const repository = createStudioRepository();
  assertSuccess(run(workspace, "init", "--yes", "--repo", repository));
  const studio = path.join(workspace, "studio");
  assertSuccess(run(workspace, "init", "--yes"));
  git(studio, "checkout", "--detach");
  const movedRepository = temporaryDirectory("moved-upstream");
  git(workspace, "clone", repository, movedRepository);
  git(studio, "remote", "set-url", "origin", movedRepository);
  const workspaceSource = path.join(movedRepository, "packages", "common", "cli", "src", "workspace.js");
  writeFileSync(workspaceSource, readFileSync(workspaceSource, "utf8")
    .replace('  "./studio/lib/system/*",', '  "./studio/lib/system/*",\n  "./studio/new-modules/*",'));
  git(movedRepository, "add", ".");
  git(movedRepository, "commit", "-m", "new repository integration");
  const currentHead = git(studio, "rev-parse", "HEAD");
  assertSuccess(run(workspace, "upgrade", "--dry-run"));
  assert.equal(git(studio, "rev-parse", "HEAD"), currentHead);
  assertSuccess(run(workspace, "upgrade"));
  assert.equal(git(studio, "rev-parse", "HEAD"), git(movedRepository, "rev-parse", "HEAD"));
  assert.equal(parse(readFileSync(path.join(workspace, "project.yaml"), "utf8"))
    .modules.includes("./studio/new-modules/*"), true);
  writeFileSync(path.join(studio, "README.md"), "local change\n");
  const rejected = run(workspace, "upgrade");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /local changes/);
});

test("init persists the shared application database", () => {
  const workspace = temporaryDirectory("init-database");
  const result = run(
    workspace,
    "init",
    "--yes",
    "--skip-studio",
    "--database-url",
    "jdbc:postgresql://localhost:5432/app",
    "--database-username",
    "app_user",
    "--database-password",
    "app_password",
  );

  assertSuccess(result);
  assert.deepEqual(parse(readFileSync(path.join(workspace, ".code-studio/local.yaml"), "utf8")), {
    database: {
      url: "jdbc:postgresql://localhost:5432/app",
      username: "app_user",
      password: "app_password",
    },
    // 元数据构建只读 metadataDatabase：init 必须一起写出来，否则新工作区第一次构建就失败。
    metadataDatabase: {
      url: "jdbc:postgresql://localhost:5432/app",
      username: "app_user",
      password: "app_password",
      schema: "code_studio",
    },
  });
});

test("init adds missing Studio catalog entries without replacing host versions", () => {
  const workspace = temporaryDirectory("catalog-defaults");
  const repository = createStudioRepository();
  writeFileSync(path.join(workspace, "project.yaml"), "modules: []\nplugins: []\n");
  writeFileSync(
    path.join(workspace, "libs.versions.toml"),
    "# keep this comment\n[versions]\nkotlin = \"2.4.0\"\n\n[libraries]\nexample = { module = \"example:library\" } # keep this entry\n",
  );
  git(workspace, "init", "-q", "-b", "main");

  const result = run(workspace, "init", "--yes", "--studio-repo", repository);

  assertSuccess(result);
  const catalog = readFileSync(path.join(workspace, "libs.versions.toml"), "utf8");
  assert.match(catalog, /^# keep this comment/m);
  assert.match(catalog, /^kotlin = "2\.4\.0"$/m);
  assert.match(catalog, /example = .*# keep this entry/);
  assert.match(catalog, /^kotlinx-serialization-json = \{ module = "org\.jetbrains\.kotlinx:kotlinx-serialization-json", version\.ref = "serialization" \}$/m);
});

test("init dry-run leaves an empty directory untouched", () => {
  const workspace = temporaryDirectory("dry-run");
  const result = run(workspace, "init", "--yes", "--dry-run", "--skip-submodule");
  assertSuccess(result);
  assert.match(result.stdout, /would write/);
  assert.deepEqual(readdirSync(workspace), []);
});

test("add app dry-run includes both modules without writing files", () => {
  const workspace = temporaryDirectory("add-dry-run");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));

  const result = run(workspace, "add", "app", "orders", "--dry-run");

  assertSuccess(result);
  assert.match(result.stdout, /would write .*apps.*orders.*module\.yaml/);
  assert.doesNotMatch(result.stdout, /would write .*lib.*infra/);
  assert.match(result.stdout, /would write .*lib.*orders-lib.*module\.yaml/);
  assert.match(result.stdout, /would write .*contributors\.json/);
  assert.equal(existsSync(path.join(workspace, "apps", "orders")), false);
  assert.equal(existsSync(path.join(workspace, "lib", "infra", "system-user")), false);
  assert.equal(existsSync(path.join(workspace, "lib", "orders-lib")), false);
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8")),
    { formatVersion: 1, contributors: {} },
  );
});

test("add app creates a companion library and autonomous contributors", () => {
  const workspace = temporaryDirectory("add");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  const runtimeContributors = writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));
  assertSuccess(run(workspace, "add", "library", "identity/users"));

  const appModule = readFileSync(path.join(workspace, "apps", "orders", "module.yaml"), "utf8");
  const companionLibraryModule = readFileSync(path.join(workspace, "lib", "orders-lib", "module.yaml"), "utf8");
  const libraryModule = readFileSync(path.join(workspace, "lib", "identity", "users", "module.yaml"), "utf8");
  assert.match(appModule, /product: jvm\/app/);
  assert.match(companionLibraryModule, /product: jvm\/lib/);
  assert.match(libraryModule, /product: jvm\/lib/);
  assert.match(appModule, /\/\/studio\/build-config\/code-studio\.module-template\.yaml/);
  assert.doesNotMatch(appModule, /\/\/lib\/infra\//);
  assert.match(appModule, /\/\/lib\/orders-lib/);
  assert.match(appModule, /\/\/studio\/lib\/common\/studio\/impl-studio-ktor/);
  assert.match(appModule, /\/\/studio\/lib\/system\/user/);
  assert.match(appModule, /\/\/studio\/lib\/common\/database\/impl-database-ktor/);
  assert.match(appModule, /mainClass: application\.orders\.ApplicationKt/);
  // 业务库承载元数据生成的实体、Service 与 Controller，必须带持久化与 CRUD 依赖。
  assert.match(companionLibraryModule, /\/\/studio\/build-config\/persistence\.module-template\.yaml/);
  assert.match(companionLibraryModule, /\/\/studio\/build-config\/dependency-injection\.module-template\.yaml/);
  assert.match(companionLibraryModule, /\/\/studio\/lib\/common\/crud\/platform-crud/);
  assert.match(companionLibraryModule, /\/\/studio\/lib\/common\/lowcode\/lowcode-runtime: exported/);
  assert.match(companionLibraryModule, /\/\/studio\/lib\/common\/dictionary\/translation/);
  assert.match(companionLibraryModule, /moduleId: ":lib:orders-lib"/);
  assert.match(libraryModule, /\/\/studio\/lib\/common\/crud\/platform-crud/);
  assert.match(libraryModule, /moduleId: ":lib:identity:users"/);
  const applicationSource = readFileSync(path.join(workspace, "apps", "orders", "src", "main", "kotlin", "application", "orders", "Application.kt"), "utf8");
  assert.match(applicationSource, /^package application\.orders\n/);
  assert.match(applicationSource, /EngineMain\.main\(configArguments \+ args\)/);
  assert.match(applicationSource, /installStarters\(getKoin\(\)\.getAll<AppStarter>\(\)\)/);
  assert.doesNotMatch(applicationSource, /runApplicationDevelopmentHost/);
  assert.match(
    readFileSync(path.join(workspace, "apps", "orders", "src", "main", "resources", "logback.xml"), "utf8"),
    /<logger name="org\.flywaydb" level="ERROR"\/>/,
  );
  assert.equal(existsSync(path.join(workspace, ".run", "Code Studio - Create Application.run.xml")), false);

  const applicationContributor = JSON.parse(readFileSync(path.join(workspace, "apps", "orders", "src", "main", "resources", "META-INF", "code-studio", "contributor.json"), "utf8"));
  assert.deepEqual(applicationContributor.requires, ["orders-lib", ...EXPECTED_SOURCE_RUNTIME_CONTRIBUTOR_IDS]);
  assert.equal(existsSync(path.join(workspace, "apps", "orders", "src", "main", "lowcode-metadata", "metadata.json")), false);

  assert.equal(existsSync(path.join(workspace, "lib", "infra")), false);

  const contributor = JSON.parse(readFileSync(path.join(workspace, "lib", "identity", "users", "src", "main", "resources", "META-INF", "code-studio", "contributor.json"), "utf8"));
  assert.deepEqual(contributor, {
    formatVersion: 1,
    id: "identity.users",
    migrationLocation: "classpath:db/studio/metadata/identity.users",
    requires: [],
  });
  const initialMigration = path.join(workspace, "lib", "identity", "users", "src", "main", "lowcode-metadata", "db", "studio", "migration", "R__identity_users_contributor.sql");
  assert.equal(existsSync(initialMigration), true);
  assert.match(readFileSync(initialMigration, "utf8"), /\$\{contributorId\}/);
  assert.equal(existsSync(path.join(workspace, "lib", "identity", "users", "src", "main", "lowcode-metadata", "metadata.json")), false);
  const project = parse(readFileSync(path.join(workspace, "project.yaml"), "utf8"));
  assert.deepEqual(project.modules, [
    "./apps/*",
    "./lib/*",
    "./lib/*/*",
    "./studio/build-tools/*",
    "./studio/lib/biz/*",
    "./studio/lib/biz/iot/*",
    "./studio/lib/common/*/*",
    "./studio/lib/system/*",
  ]);
  assert.deepEqual(project.plugins, [
    "./studio/build-tools/source-generation",
    "./studio/build-tools/dto-analysis",
  ]);
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8")),
    {
      formatVersion: 1,
      contributors: {
        ...runtimeContributors,
        "identity.users": "lib/identity/users",
        orders: "apps/orders",
        "orders-lib": "lib/orders-lib",
      },
    },
  );

  const duplicate = run(workspace, "add", "app", "orders");
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /contributor id orders already exists/);
});

test("metadata editing commands reject file writes and direct users to PostgreSQL", () => {
  const workspace = temporaryDirectory("addmodel");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule", "--app", "shop"));
  for (const kind of ["model", "dto"]) {
    const result = run(workspace, "add", kind, "shop-lib", "product", "--field", "name:String");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /PostgreSQL/);
  }
  assert.equal(existsSync(path.join(workspace, "lib", "shop-lib", "src", "main", "lowcode-metadata", "metadata.json")), false);
});

test("add app writes a deployment compose file and package command validates module kind", () => {
  const workspace = temporaryDirectory("package");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));

  const compose = readFileSync(path.join(workspace, "apps", "orders", "docker-compose.yml"), "utf8");
  assert.match(compose, /eclipse-temurin:21-jre/);
  assert.match(compose, /APPLICATION_ARTIFACT/);
  assert.match(compose, /application\.jar/);

  // package 只接受 jvm/app 模块；库模块直接拒绝，不会尝试打包。
  assertSuccess(run(workspace, "add", "library", "sales"));
  const rejected = run(workspace, "package", "sales");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /requires a jvm\/app module/);
});


test("add app writes split backend and frontend pipelines with directory-scoped triggers", () => {
  const workspace = temporaryDirectory("teamcity");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));

  const backendDir = path.join(workspace, "apps", "orders", ".teamcity-orders-backend");
  const frontendDir = path.join(workspace, "apps", "orders", ".teamcity-orders-frontend");
  const backendSettings = path.join(backendDir, "settings.kts");
  const frontendSettings = path.join(frontendDir, "settings.kts");
  assert.ok(existsSync(backendSettings), "backend settings.kts should exist");
  assert.ok(existsSync(path.join(backendDir, "pom.xml")), "backend pom.xml should exist");
  // 编排只有 studio/scripts/deploy 一份，流水线目录不再放第二套 compose。
  assert.equal(existsSync(path.join(backendDir, "docker-compose.yml")), false);
  assert.ok(existsSync(frontendSettings), "frontend settings.kts should exist");
  assert.ok(existsSync(path.join(frontendDir, "pom.xml")), "frontend pom.xml should exist");
  assert.equal(existsSync(path.join(workspace, "apps", "orders", ".teamcity-orders")), false);

  const backend = readFileSync(backendSettings, "utf8");
  assert.match(backend, /Application_orders_Backend_Development_Deploy/);
  assert.match(backend, /Application_orders_Backend_Production_Deploy/);
  assert.match(backend, /paused = false/);
  assert.match(backend, /paused = true/);
  assert.match(backend, /Deploy orders backend/);
  assert.match(backend, /APPLICATION_ID.*orders/);
  assert.match(backend, /teamcity\.agent\.work\.dir/);
  assert.doesNotMatch(backend, /npm run build/);
  assert.doesNotMatch(backend, /ui\/dist/);
  assert.match(backend, /triggerRules", "\+:apps\/orders\/\*\*\\n-:apps\/orders\/ui\/\*\*"/);

  const frontend = readFileSync(frontendSettings, "utf8");
  assert.match(frontend, /Application_orders_Frontend_Development_Deploy/);
  assert.match(frontend, /Application_orders_Frontend_Production_Deploy/);
  assert.match(frontend, /npm ci/);
  assert.match(frontend, /npm run build/);
  assert.match(frontend, /APPLICATION_FRONTEND_DEPLOY_COMMAND/);
  assert.match(frontend, /triggerRules", "\+:apps\/orders\/ui\/\*\*"/);

  const backendPom = readFileSync(path.join(backendDir, "pom.xml"), "utf8");
  assert.match(backendPom, /teamcity-orders-backend/);
  assert.match(backendPom, /configs-dsl-kotlin-latest/);

  // legacy 布局的应用自带编排仍在应用目录；flat 布局由平台套件提供，见 deployment 用例。
  const compose = readFileSync(path.join(workspace, "apps", "orders", "docker-compose.yml"), "utf8");
  assert.match(compose, /eclipse-temurin:21-jre/);
  assert.match(compose, /APPLICATION_ARTIFACT/);

  // generate pipeline 不覆盖已有文件
  const customSettings = backend.replace("Deploy orders backend", "Deploy orders backend custom");
  writeFileSync(backendSettings, customSettings);
  const result = run(workspace, "generate", "pipeline", "orders");
  assertSuccess(result);
  assert.equal(readFileSync(backendSettings, "utf8"), customSettings);
});

test("generate pipeline --target desktop adds Electron packaging without changing web files", () => {
  const workspace = temporaryDirectory("desktop-pipeline");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));

  const settingsFile = path.join(workspace, "apps", "orders", ".teamcity-orders-backend", "settings.kts");
  const webSettings = readFileSync(settingsFile, "utf8");
  assert.doesNotMatch(webSettings, /Desktop_Package/);
  const customSettings = webSettings + "\n// user-owned pipeline\n";
  writeFileSync(settingsFile, customSettings);

  const moduleFile = path.join(workspace, "apps/orders/module.yaml");
  const oldModule = readFileSync(moduleFile, "utf8").replace("  - //studio/lib/common/object-storage/impl-object-storage-local\n", "");
  writeFileSync(moduleFile, oldModule);
  assertSuccess(run(workspace, "generate", "pipeline", "orders", "--target", "desktop", "--dry-run"));
  assert.equal(readFileSync(moduleFile, "utf8"), oldModule);
  assert.equal(existsSync(path.join(workspace, "apps/orders/desktop")), false);

  const result = run(workspace, "generate", "pipeline", "orders", "--target", "desktop");
  assertSuccess(result);

  assert.equal(readFileSync(settingsFile, "utf8"), customSettings);
  assert.match(readFileSync(moduleFile, "utf8"), /\/\/studio\/lib\/common\/object-storage\/impl-object-storage-local/);
  const desktopSettings = readFileSync(path.join(workspace, "apps/orders/.teamcity-orders-desktop/settings.kts"), "utf8");
  assert.match(desktopSettings, /Application_orders_Desktop_Mac/);
  assert.match(desktopSettings, /Application_orders_Desktop_Windows/);
  assert.match(desktopSettings, /Application_orders_Desktop_Linux/);
  assert.match(desktopSettings, /paused = true/);
  assert.match(desktopSettings, /node apps\/orders\/desktop\/build.cjs/);
  assert.doesNotMatch(desktopSettings, /param\("env.APPLE_/);

  const desktopDir = path.join(workspace, "apps/orders/desktop");
  const shellFile = path.join(desktopDir, "main.cjs");
  const packageFile = path.join(desktopDir, "package.json");
  assert.ok(existsSync(shellFile), "desktop/main.cjs should exist");
  assert.ok(existsSync(packageFile), "desktop-package.json should exist");

  const shell = readFileSync(shellFile, "utf8");
  assert.match(shell, /requestSingleInstanceLock/);
  const runtime = readFileSync(path.join(desktopDir, "runtime.cjs"), "utf8");
  assert.match(runtime, /jdbc:sqlite:/);
  assert.match(runtime, /127\.0\.0\.1/);

  const desktopPackage = JSON.parse(readFileSync(packageFile, "utf8"));
  assert.equal(desktopPackage.main, "main.cjs");
  assert.match(desktopPackage.scripts.dist, /electron-builder/);
  const lock = JSON.parse(readFileSync(path.join(desktopDir, "package-lock.json"), "utf8"));
  assert.equal(lock.name, desktopPackage.name);
  assert.deepEqual(lock.packages[""].devDependencies, desktopPackage.devDependencies);
  const editedShell = shell + "\n// custom desktop behavior\n";
  writeFileSync(shellFile, editedShell);
  assertSuccess(run(workspace, "generate", "pipeline", "orders", "--target", "desktop", "--target", "web"));
  assert.equal(readFileSync(shellFile, "utf8"), editedShell);
  assert.equal(readFileSync(settingsFile, "utf8"), customSettings);
  assert.equal(readFileSync(moduleFile, "utf8").match(/impl-object-storage-local/g).length, 1);
});

test("desktop pipeline uses the resolved nested application directory", () => {
  const workspace = temporaryDirectory("desktop-nested-pipeline");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "sales/orders"));
  assertSuccess(run(workspace, "generate", "pipeline", "sales/orders", "--target", "desktop"));
  assert.ok(existsSync(path.join(workspace, "apps/sales/orders/desktop/build.cjs")));
  const settings = readFileSync(path.join(workspace, "apps/sales/orders/.teamcity-orders-desktop/settings.kts"), "utf8");
  assert.match(settings, /node apps\/sales\/orders\/desktop\/build.cjs/);
  assert.equal(existsSync(path.join(workspace, "apps/orders/desktop")), false);
});

test("desktop rejects legacy applications without SQLite initialization before changing files", () => {
  const workspace = temporaryDirectory("desktop-legacy");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));
  rmSync(path.join(workspace, "apps/orders/src/main/resources/db/migration-sqlite"), { recursive: true });
  const moduleFile = path.join(workspace, "apps/orders/module.yaml");
  const original = readFileSync(moduleFile, "utf8");
  const result = run(workspace, "generate", "pipeline", "orders", "--target", "desktop");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /desktop requires application SQLite initialization migrations/);
  assert.equal(readFileSync(moduleFile, "utf8"), original);
  assert.equal(existsSync(path.join(workspace, "apps/orders/desktop")), false);
  assert.equal(existsSync(path.join(workspace, "apps/orders/.teamcity-orders-desktop")), false);
});

test("generate pipeline rejects unknown targets and keeps web default", () => {
  const workspace = temporaryDirectory("pipeline-target");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));

  const failure = run(workspace, "generate", "pipeline", "orders", "--target", "desktopx");
  assert.notEqual(failure.status, 0);
  assert.match(failure.stderr + failure.stdout, /unknown pipeline target desktopx/);

  const accepted = run(workspace, "generate", "pipeline", "orders", "--target", "web");
  assertSuccess(accepted);
});

test("iot preset adds IoT dependencies and contributors", () => {
  const workspace = temporaryDirectory("preset");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule", "--app", "iotdemo", "--preset", "iot"));

  const module = readFileSync(path.join(workspace, "apps", "iotdemo", "module.yaml"), "utf8");
  assert.match(module, /\/\/studio\/lib\/biz\/iot/);
  assert.match(module, /\/\/studio\/lib\/biz\/iot\/impl-iot-ktor/);
  assert.match(module, /\/\/studio\/lib\/biz\/iot\/protocol-reader/);
  assert.match(module, /\/\/studio\/lib\/system\/area/);

  const commonConfig = readFileSync(path.join(workspace, "apps", "iotdemo", "src", "main", "resources", "config", "common.yaml"), "utf8");
  assert.doesNotMatch(commonConfig, /app\.collection|app\.simulator|IOT_COLLECTION|IOT_SIMULATOR/);

  const contributor = JSON.parse(readFileSync(path.join(workspace, "apps", "iotdemo", "src", "main", "resources", "META-INF", "code-studio", "contributor.json"), "utf8"));
  assert.ok(contributor.requires.includes("iot"));
  assert.ok(contributor.requires.includes("system-area"));
  // 业务项目维度已退役：租户是唯一隔离维度，预设不再装配 biz-project。
  assert.ok(!contributor.requires.includes("biz-project"));

  const packageDirectory = path.join(workspace, "apps", "iotdemo", "src", "main", "kotlin", "application", "iotdemo");
  assert.equal(existsSync(path.join(packageDirectory, "CollectionStarter.kt")), false);
  assert.equal(existsSync(path.join(packageDirectory, "SimulationStarter.kt")), false);
  assert.equal(existsSync(path.join(packageDirectory, "SimulationEngine.kt")), false);

  // 默认预设不引入 IoT 依赖或生命周期文件。
  const plain = temporaryDirectory("preset-none");
  assertSuccess(run(plain, "init", "--yes", "--skip-submodule", "--app", "plain"));
  const plainModule = readFileSync(path.join(plain, "apps", "plain", "module.yaml"), "utf8");
  assert.doesNotMatch(plainModule, /\/\/studio\/lib\/biz\/iot/);
  assert.doesNotMatch(plainModule, /\/\/studio\/lib\/biz\/iot\/impl-iot-ktor/);

  // 非法预设与位置错误都要拒绝。
  const invalid = run(plain, "add", "app", "bad", "--preset", "unknown");
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /--preset must be one of/);
  const misplaced = run(plain, "add", "library", "misplaced", "--preset", "iot");
  assert.notEqual(misplaced.status, 0);
  assert.match(misplaced.stderr, /--preset is only valid/);
});

test("add validates contributor and Kotlin Toolchain module identity before writing", () => {
  const workspace = temporaryDirectory("identity-conflict");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  assertSuccess(run(workspace, "add", "library", "orders"));

  const duplicateId = run(workspace, "add", "app", "orders");
  assert.notEqual(duplicateId.status, 0);
  assert.match(duplicateId.stderr, /contributor id orders already exists/);
  assert.equal(existsSync(path.join(workspace, "apps", "orders")), false);

  assertSuccess(run(workspace, "add", "library", "sales/invoices"));
  const duplicateModuleName = run(workspace, "add", "app", "fulfillment/invoices");
  assert.notEqual(duplicateModuleName.status, 0);
  assert.match(duplicateModuleName.stderr, /Kotlin Toolchain module name invoices already exists/);
  assert.equal(existsSync(path.join(workspace, "apps", "fulfillment", "invoices")), false);

  assertSuccess(run(workspace, "add", "library", "payments-lib"));
  const companionConflict = run(workspace, "add", "app", "payments");
  assert.notEqual(companionConflict.status, 0);
  assert.match(companionConflict.stderr, /contributor id payments-lib already exists/);
  assert.equal(existsSync(path.join(workspace, "apps", "payments")), false);
});

test("additional applications use repository infrastructure without copying it", () => {
  const workspace = temporaryDirectory("shared-infrastructure");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));
  assertSuccess(run(workspace, "add", "app", "billing"));

  const billingModule = readFileSync(path.join(workspace, "apps", "billing", "module.yaml"), "utf8");
  assert.match(billingModule, /\/\/studio\/lib\/common\/studio\/impl-studio-ktor/);
  assert.match(billingModule, /\/\/lib\/billing-lib/);
  const contributors = JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8"));
  assert.equal(existsSync(path.join(workspace, "lib", "infra")), false);
  assert.equal(contributors.contributors.billing, "apps/billing");
  assert.equal(contributors.contributors["billing-lib"], "lib/billing-lib");
});

test("published mode generates only the application shell and companion library", () => {
  const workspace = temporaryDirectory("published");
  writeFileSync(
    path.join(workspace, "libs.versions.toml"),
    "# preserved catalog comment\n[versions]\nkotlin = \"2.4.0\"\n\n[libraries]\nexample = { module = \"example:library\" } # preserved entry\n",
  );

  assertSuccess(run(
    workspace,
    "init",
    "--yes",
    "--skip-submodule",
    "--infra",
    "published",
    "--platform-version",
    "2026.09.01",
  ));
  assertSuccess(run(workspace, "add", "app", "orders"));
  assertSuccess(run(workspace, "add", "app", "billing", "--infra", "published"));

  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "infrastructure.json"), "utf8")),
    { formatVersion: 1, mode: "published", platformVersion: "2026.09.01" },
  );
  assert.equal(existsSync(path.join(workspace, "lib", "infra")), false);
  assert.equal(existsSync(path.join(workspace, "lib", "orders-lib", "module.yaml")), true);
  assert.equal(existsSync(path.join(workspace, "lib", "billing-lib", "module.yaml")), true);
  assert.equal(parse(readFileSync(path.join(workspace, "project.yaml"), "utf8")).modules.includes("./lib/*/*"), false);

  const appModule = readFileSync(path.join(workspace, "apps", "orders", "module.yaml"), "utf8");
  assert.match(appModule, /bom: \$libs\.addzero\.platform\.bom/);
  const desktop = run(workspace, "generate", "pipeline", "orders", "--target", "desktop");
  assert.notEqual(desktop.status, 0);
  assert.match(desktop.stderr, /desktop currently requires source infrastructure/);
  assert.equal(existsSync(path.join(workspace, "apps/orders/desktop")), false);
  assert.equal(readFileSync(path.join(workspace, "apps/orders/module.yaml"), "utf8"), appModule);
  assert.match(appModule, /\$libs\.addzero\.system\.user/);
  assert.match(appModule, /\$libs\.addzero\.system\.file/);
  assert.match(appModule, /\$libs\.addzero\.system\.foundation/);
  assert.match(appModule, /\$libs\.addzero\.starter\.cache/);
  assert.match(appModule, /\$libs\.addzero\.object\.storage\.postgresql/);
  assert.match(appModule, /\$libs\.addzero\.crud/);
  assert.match(appModule, /\$libs\.addzero\.starter\.business\.controller/);
  assert.match(appModule, /\$libs\.addzero\.starter\.openapi/);
  assert.match(appModule, /\$libs\.addzero\.starter\.scheduled\.jobs/);
  assert.match(appModule, /\$libs\.addzero\.object\.storage\.minio/);
  assert.match(appModule, /contributorClasspath:/);
  for (const artifact of EXPECTED_PLATFORM_ARTIFACTS) {
    assert.match(appModule, new RegExp(`\\$libs\\.${`addzero-${artifact}`.replaceAll("-", "\\.")}`));
  }
  for (const contributorId of EXPECTED_CONTRIBUTOR_IDS) {
    assert.match(appModule, new RegExp(`site\\.addzero:${contributorId}:2026\\.09\\.01`));
  }
  const contributor = JSON.parse(readFileSync(
    path.join(workspace, "apps", "orders", "src", "main", "resources", "META-INF", "code-studio", "contributor.json"),
    "utf8",
  ));
  assert.deepEqual(contributor.requires, ["orders-lib", ...EXPECTED_CONTRIBUTOR_IDS]);

  const catalog = readFileSync(path.join(workspace, "libs.versions.toml"), "utf8");
  assert.match(catalog, /^# preserved catalog comment/m);
  assert.match(catalog, /example = .*# preserved entry/);
  assert.match(catalog, /addzero-platform = "2026\.09\.01"/);
  assert.match(catalog, /addzero-platform-bom = \{ module = "site\.addzero:platform-bom", version\.ref = "addzero-platform" \}/);
  for (const artifact of EXPECTED_PLATFORM_ARTIFACTS) {
    assert.match(catalog, new RegExp(`addzero-${artifact} = \\{ module = "site\\.addzero:${artifact}" \\}`));
  }
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(workspace, ".code-studio", "contributors.json"), "utf8")),
    {
      formatVersion: 1,
      contributors: {
        billing: "apps/billing",
        "billing-lib": "lib/billing-lib",
        orders: "apps/orders",
        "orders-lib": "lib/orders-lib",
      },
    },
  );
});

test("infrastructure mode and catalog conflicts fail before scaffolding", () => {
  const sourceWorkspace = temporaryDirectory("mode-conflict");
  assertSuccess(run(sourceWorkspace, "init", "--yes", "--skip-submodule", "--infra", "source"));
  const sourceConflict = run(sourceWorkspace, "add", "app", "orders", "--infra", "published");
  assert.notEqual(sourceConflict.status, 0);
  assert.match(sourceConflict.stderr, /workspace infrastructure is source, not published/);
  assert.equal(existsSync(path.join(sourceWorkspace, "apps", "orders")), false);

  const invalidVersion = run(
    temporaryDirectory("invalid-version"),
    "init",
    "--yes",
    "--skip-submodule",
    "--infra",
    "source",
    "--platform-version",
    "2026.08.28",
  );
  assert.notEqual(invalidVersion.status, 0);
  assert.match(invalidVersion.stderr, /only valid with --infra published/);

  const catalogWorkspace = temporaryDirectory("catalog-conflict");
  writeFileSync(path.join(catalogWorkspace, "project.yaml"), "modules: []\nplugins: []\n");
  writeFileSync(
    path.join(catalogWorkspace, "libs.versions.toml"),
    "[libraries]\naddzero-system-user = { module = \"other:user\" }\n",
  );
  const catalogConflict = run(
    catalogWorkspace,
    "init",
    "--yes",
    "--skip-submodule",
    "--infra",
    "published",
  );
  assert.notEqual(catalogConflict.status, 0);
  assert.match(catalogConflict.stderr, /catalog alias addzero-system-user conflicts/);
  assert.equal(existsSync(path.join(catalogWorkspace, ".code-studio", "infrastructure.json")), false);
  assert.equal(readFileSync(path.join(catalogWorkspace, "project.yaml"), "utf8"), "modules: []\nplugins: []\n");

  const ambiguousWorkspace = temporaryDirectory("ambiguous-mode");
  writeFileSync(path.join(ambiguousWorkspace, "project.yaml"), "modules: []\nplugins: []\n");
  const ambiguous = run(ambiguousWorkspace, "add", "app", "orders");
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stderr, /infrastructure mode cannot be inferred/);
  assert.equal(existsSync(path.join(ambiguousWorkspace, "apps", "orders")), false);
});

test("published dry-run performs no writes", () => {
  const workspace = temporaryDirectory("published-dry-run");
  const result = run(
    workspace,
    "init",
    "--yes",
    "--dry-run",
    "--skip-submodule",
    "--infra",
    "published",
  );
  assertSuccess(result);
  assert.match(result.stdout, /would write .*infrastructure\.json/);
  assert.match(result.stdout, /would write .*libs\.versions\.toml/);
  assert.deepEqual(readdirSync(workspace), []);
});

test("hyphenated app IDs map to valid Kotlin packages", () => {
  const workspace = temporaryDirectory("hyphenated-app");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  assertSuccess(run(workspace, "add", "app", "my-app"));

  const application = path.join(workspace, "apps", "my-app", "src", "main", "kotlin", "application", "my_app", "Application.kt");
  assert.match(readFileSync(application, "utf8"), /^package application\.my_app/m);
  assert.match(readFileSync(path.join(workspace, "apps", "my-app", "module.yaml"), "utf8"), /application\.my_app\.ApplicationKt/);
  assert.equal(existsSync(path.join(workspace, "lib", "my-app-lib", "module.yaml")), true);
});

test("refresh delegates to the selected contributor task", () => {
  const workspace = temporaryDirectory("refresh");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  assertSuccess(run(workspace, "add", "library", "identity/users"));
  const executable = path.join(workspace, "kotlin");
  writeFileSync(executable, "#!/usr/bin/env node\nrequire('node:fs').writeFileSync('.task-invocation', process.argv.slice(2).join(' '));\n");
  chmodSync(executable, 0o755);

  assertSuccess(run(workspace, "refresh", "identity/users"));

  assert.equal(
    readFileSync(path.join(workspace, ".task-invocation"), "utf8"),
    "task :users:refreshCodeStudioMetadata@source-generation",
  );

  assertSuccess(run(workspace, "sync", "identity/users"));
  assert.equal(
    readFileSync(path.join(workspace, ".task-invocation"), "utf8"),
    "task :users:codeStudioSync@source-generation",
  );
});

test("dev runs application modules with their dependency classpath", () => {
  const workspace = temporaryDirectory("dev-app");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  assertSuccess(run(workspace, "add", "app", "orders"));
  const executable = path.join(workspace, "kotlin");
  writeFileSync(executable, "#!/usr/bin/env node\nrequire('node:fs').writeFileSync('.task-invocation', process.argv.slice(2).join(' '));\n");
  chmodSync(executable, 0o755);

  assertSuccess(run(workspace, "dev", "orders"));

  assert.equal(readFileSync(path.join(workspace, ".task-invocation"), "utf8"), "run -m orders -p jvm");
});

test("dev refuses library contributors and points at the application Studio", () => {
  const workspace = temporaryDirectory("dev-library");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule"));
  assertSuccess(run(workspace, "add", "library", "identity/users"));

  const rejected = run(workspace, "dev", "identity/users");

  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /only runs application modules/);
  assert.match(rejected.stderr, /app\.studio\.editableContributors/);
});

test("doctor validates the cloned checkout and contributor graph", () => {
  const workspace = temporaryDirectory("doctor");
  const repository = createStudioRepository();
  assertSuccess(run(workspace, "init", "--yes", "--repo", repository));
  assertSuccess(run(workspace, "add", "library", "foundation"));
  assertSuccess(run(workspace, "add", "library", "users"));

  const usersManifest = path.join(workspace, "lib", "users", "src", "main", "resources", "META-INF", "code-studio", "contributor.json");
  const users = JSON.parse(readFileSync(usersManifest, "utf8"));
  users.requires = ["foundation"];
  writeFileSync(usersManifest, `${JSON.stringify(users, null, 2)}\n`);

  const healthy = run(workspace, "doctor");
  assertSuccess(healthy);
  assert.match(healthy.stdout, /ok 2 contributors/);

  const foundationMigrations = path.join(workspace, "lib", "foundation", "src", "main", "lowcode-metadata", "db", "studio", "migration");
  const userMigrations = path.join(workspace, "lib", "users", "src", "main", "lowcode-metadata", "db", "studio", "migration");
  writeFileSync(path.join(foundationMigrations, "V1__foundation.sql"), "SELECT '${contributorId}';\n");
  writeFileSync(path.join(userMigrations, "V1__users.sql"), "SELECT '${contributorId}';\n");
  const conflicting = run(workspace, "doctor");
  assert.notEqual(conflicting.status, 0);
  assert.match(conflicting.stderr, /Flyway version 1 conflicts/);
  rmSync(path.join(userMigrations, "V1__users.sql"));

  users.requires = ["missing"];
  writeFileSync(usersManifest, `${JSON.stringify(users, null, 2)}\n`);
  const unhealthy = run(workspace, "doctor");
  assert.notEqual(unhealthy.status, 0);
  assert.match(unhealthy.stderr, /requires missing contributor missing/);
});

test("doctor validates published mode and resolves the generated workspace", () => {
  const workspace = temporaryDirectory("published-doctor");
  const repository = createStudioRepository();
  assertSuccess(run(workspace, "init", "--yes", "--repo", repository, "--infra", "published"));
  assertSuccess(run(workspace, "add", "app", "orders"));
  // 工具链入口只有 studio/kotlin 一处：桩替换它也验证 CLI 确实走这条路。
  const executable = path.join(workspace, "studio", "kotlin");
  writeFileSync(
    executable,
    "#!/usr/bin/env node\nrequire('node:fs').writeFileSync('.doctor-build', process.argv.slice(2).join(' '));\n",
  );
  chmodSync(executable, 0o755);

  const healthy = run(workspace, "doctor");

  assertSuccess(healthy);
  assert.match(healthy.stdout, /ok published infrastructure 2026\.08\.28/);
  assert.equal(
    readFileSync(path.join(workspace, ".doctor-build"), "utf8"),
    "task :orders:compileCodeStudioSources@source-generation",
  );
});

test("flat layout scaffolds the studio deployment kit wrappers instead of per-app compose", () => {
  const workspace = temporaryDirectory("flat-deploy");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule", "--layout", "flat"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders"));

  // 部署逻辑只有一份：应用侧是薄封装，真值在 studio/scripts/deploy。
  for (const file of ["deploy.sh", "bootstrap.sh", "host-deploy.sh"]) {
    const target = path.join(workspace, "scripts", file);
    assert.ok(existsSync(target), `${file} should exist`);
    assert.equal((statSync(target).mode & 0o111) !== 0, true, `${file} must be executable`);
  }
  // 薄封装转调平台套件；宿主 sudo 入口直接转调应用脚本，不重复实现发布逻辑。
  for (const file of ["deploy.sh", "bootstrap.sh"]) {
    assert.match(readFileSync(path.join(workspace, "scripts", file), "utf8"), /studio\/scripts\/deploy/);
  }
  // 应用目录与流水线目录都不再各放一份 compose/nginx。
  assert.equal(existsSync(path.join(workspace, "backend", "docker-compose.yml")), false);
  assert.equal(existsSync(path.join(workspace, ".teamcity-orders-backend", "docker-compose.yml")), false);

  const backend = readFileSync(path.join(workspace, ".teamcity-orders-backend", "settings.kts"), "utf8");
  assert.doesNotMatch(backend, /测试应用/);
  assert.doesNotMatch(backend, /\/opt\//);
  assert.match(backend, /env\.APPLICATION_DEPLOY_DIR", "\/root\/DockerCompose\/orders"/);
  assert.match(backend, /sudo -n \/usr\/local\/sbin\/orders-deploy backend/);
  assert.match(backend, /equals\("teamcity\.agent\.name", "okm182_1"\)/);
  // exists() 不能用来查构建自身参数，否则构建会永远等不到可用 agent。
  assert.doesNotMatch(backend, /exists\("env\.APPLICATION_DEPLOY_COMMAND"\)/);

  const frontend = readFileSync(path.join(workspace, ".teamcity-orders-frontend", "settings.kts"), "utf8");
  assert.doesNotMatch(frontend, /name = "测试/);
  assert.match(frontend, /sudo -n \/usr\/local\/sbin\/orders-deploy frontend/);
  assert.doesNotMatch(frontend, /exists\("env\.APPLICATION_FRONTEND_DEPLOY_COMMAND"\)/);
});

test("add app threads --app-port/--web-port into the pipelines and rejects collisions", () => {
  const workspace = temporaryDirectory("flat-ports");
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule", "--layout", "flat"));
  writeSourceRuntimeContributors(workspace);
  assertSuccess(run(workspace, "add", "app", "orders", "--app-port", "48100", "--web-port", "48240"));

  const backend = readFileSync(path.join(workspace, ".teamcity-orders-backend", "settings.kts"), "utf8");
  assert.match(backend, /env\.APPLICATION_UPSTREAM_BASE_URL", "http:\/\/127\.0\.0\.1:48100"/);
  // 未登记对外域名时前端回归本机站点端口，避免 public 为空直接 curl 失败。
  const frontend = readFileSync(path.join(workspace, ".teamcity-orders-frontend", "settings.kts"), "utf8");
  assert.match(frontend, /APPLICATION_PUBLIC_BASE_URL:-http:\/\/127\.0\.0\.1:48240/);

  // 同一宿主不能有两套端口：应用端口与站点端口相同即拒绝，且只接受 1024-65535。
  const collision = run(workspace, "add", "app", "second", "--app-port", "48240", "--web-port", "48240");
  assert.notEqual(collision.status, 0);
  assert.match(collision.stderr, /must differ/);
  const outOfRange = run(workspace, "add", "app", "third", "--app-port", "80");
  assert.notEqual(outOfRange.status, 0);
  assert.match(outOfRange.stderr, /between 1024 and 65535/);
  // 端口只在建应用时有意义。
  const wrongCommand = run(workspace, "package", "orders", "--web-port", "48241");
  assert.notEqual(wrongCommand.status, 0);
  assert.match(wrongCommand.stderr, /only valid for init --app and add app/);
});

test("app-title 只落两处：构建期 .env 与运行期种子，index.html 留占位", () => {
  const workspace = temporaryDirectory("flat-title");
  // 用例环境把 CODE_STUDIO_LAYOUT 固定成 legacy，标题回归只针对根目录 ui/ 的新布局，必须显式指定。
  assertSuccess(run(workspace, "init", "--yes", "--skip-submodule", "--layout", "flat", "--app", "orders", "--app-title", "猛矿业氨氮废水处理"));
  // index.html 只留 `%VITE_APP_TITLE%` 占位：标题的真值在 `.env`（构建期兜底）与运行期种子
  //（后端下发）里各一份。生成时把文案写进 HTML 会造出第三个副本，改品牌必漂。
  // 真正的「标签页有名字」由宿主构建期的 indexTitlePlaceholder 插件 + Vite 的 env 替换保证。
  const html = readFileSync(path.join(workspace, "ui", "index.html"), "utf8");
  assert.match(html, /<title>%VITE_APP_TITLE%<\/title>/);
  // 构建期只兜底标题；真值以运行期种子（后端下发）为准。
  const env = readFileSync(path.join(workspace, "ui", ".env"), "utf8");
  // 含非 URL 安全字符时 dotenv 值带双引号，这里只断言变量本身。
  assert.match(env, /^VITE_APP_TITLE="?猛矿业氨氮废水处理"?$/m);
  const seed = readFileSync(
    path.join(workspace, "backend/src/main/resources/db/migration/V20261112_200000__runtime_configuration_seed.sql"),
    "utf8",
  );
  assert.match(seed, /'ui', 'title', [^)]*'猛矿业氨氮废水处理'/);
  // 运行时也要设 document.title（layout 里按页面名拼接时以它为基名）。
  assert.match(readFileSync(path.join(workspace, "ui", "src", "main.ts"), "utf8"), /document\.title = appConfig\.title/);
});
