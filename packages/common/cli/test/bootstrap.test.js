import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(path.join(tmpdir(), "studio-launcher-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const env = {
  ...process.env,
  GIT_ALLOW_PROTOCOL: "file",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};
delete env.CODE_STUDIO_REPOSITORY_URL;
delete env.CODE_STUDIO_STUDIO_REPOSITORY_URL;
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const [packed] = JSON.parse(execFileSync(npm, ["pack", "--json", "--pack-destination", scratch], {
  cwd: packageRoot, encoding: "utf8",
}));
execFileSync("tar", ["-xzf", path.join(scratch, packed.filename), "-C", scratch]);
const launcher = path.join(scratch, "package", "bin", "code-studio.js");

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
}

function invoke(cwd, ...args) {
  return spawnSync(process.execPath, [launcher, ...args], { cwd, env, encoding: "utf8" });
}

function success(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
}

function writeRuntime(repository, marker) {
  const entry = path.join(repository, "packages", "common", "cli", "bin", "code-studio.js");
  mkdirSync(path.dirname(entry), { recursive: true });
  writeFileSync(entry, `
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
if (args[0] === "init") {
  const target = args[1] && !args[1].startsWith("-") ? args[1] : ".";
  fs.writeFileSync(path.resolve(target, "project.yaml"), "modules: []\\n");
}
if (args[0] === "fail") process.exit(7);
console.log(${JSON.stringify(marker)}, JSON.stringify(args));
`);
  git(repository, "add", ".");
  git(repository, "commit", "-qm", marker);
}

test("packed launcher follows repository HEAD and forwards later commands without a new package", () => {
  const repository = path.join(scratch, "upstream");
  mkdirSync(repository);
  git(repository, "init", "-qb", "main");
  writeRuntime(repository, "old-tag");
  git(repository, "tag", "v0.1.3");
  writeRuntime(repository, "current-main");
  const workspace = path.join(scratch, "new workspace");
  const initialized = invoke(scratch, "init", workspace, "--studio-repo", repository);
  success(initialized);
  assert.match(initialized.stdout, /current-main/);
  assert.equal(git(path.join(workspace, "studio"), "rev-parse", "HEAD"), git(repository, "rev-parse", "HEAD"));
  assert.equal(existsSync(path.join(scratch, "package", "src")), false);
  assert.equal(existsSync(path.join(scratch, "package", "templates")), false);
  success(invoke(workspace, "init", ".", "--yes"));
  const delegated = invoke(workspace, "future-command", "--future-option", "custom value");
  success(delegated);
  assert.match(delegated.stdout, /current-main.*future-command.*custom value/);
  writeRuntime(repository, "later-main");
  git(path.join(workspace, "studio"), "pull", "--ff-only");
  const updated = invoke(workspace, "doctor");
  success(updated);
  assert.match(updated.stdout, /later-main/);
  assert.equal(invoke(workspace, "fail").status, 7);
  const mismatched = invoke(workspace, "doctor", "--repo", "different-repository");
  assert.notEqual(mismatched.status, 0);
  assert.match(mismatched.stderr, /studio remote is/);
});

test("new checkouts require an explicit repository without filesystem changes", () => {
  const workspace = path.join(scratch, "no-default-repository");
  for (const args of [[], ["--dry-run"]]) {
    const result = invoke(scratch, "init", workspace, "--yes", ...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /repository is required.*--studio-repo/);
    assert.equal(existsSync(workspace), false);
  }
});

test("repository environment configuration is supported and explicit options take precedence", () => {
  const repository = path.join(scratch, "configured-upstream");
  mkdirSync(repository);
  git(repository, "init", "-qb", "main");
  writeRuntime(repository, "configured-repository");
  for (const [name, configured, options] of [
    ["from-environment", repository, []],
    ["from-option", "unreachable", ["--studio-repo", repository]],
  ]) {
    const workspace = path.join(scratch, name);
    const result = spawnSync(process.execPath, [launcher, "init", workspace, ...options], {
      cwd: scratch, encoding: "utf8",
      env: { ...env, CODE_STUDIO_STUDIO_REPOSITORY_URL: configured },
    });
    success(result);
    assert.equal(git(path.join(workspace, "studio"), "remote", "get-url", "origin"), repository);
  }
});

test("dry-run and nonempty targets do not clone or mutate files", () => {
  const destination = path.join(scratch, "dry-run");
  const preview = invoke(scratch, "init", destination, "--repo", "unreachable", "--dry-run");
  success(preview);
  assert.equal(existsSync(destination), false);
  mkdirSync(destination);
  writeFileSync(path.join(destination, "existing.txt"), "preserved");
  const rejected = invoke(scratch, "init", destination, "--repo", "unreachable");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /target is not empty/);
  assert.equal(readFileSync(path.join(destination, "existing.txt"), "utf8"), "preserved");
  assert.equal(existsSync(path.join(destination, "studio")), false);
});
