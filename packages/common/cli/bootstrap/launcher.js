import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const ENTRYPOINT = path.join("packages", "common", "cli", "bin", "code-studio.js");
const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed${result.stderr ? `: ${result.stderr.trim()}` : ""}`);
  return result.stdout?.trim();
}

function workspaceRoot(cwd) {
  let directory = cwd;
  while (!existsSync(path.join(directory, "project.yaml"))) {
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error("no workspace found; run code-studio init first");
    directory = parent;
  }
  return directory;
}

export async function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({
    args, allowPositionals: true, strict: false,
    options: {
      repo: { type: "string" },
      "studio-repo": { type: "string" },
      yes: { type: "boolean", short: "y" },
      "dry-run": { type: "boolean" },
    },
  });
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    process.stdout.write("Usage: code-studio init [directory] --studio-repo <url> [--yes]\nNew checkouts require a repository URL; existing workspaces use studio's origin.\nOther commands are provided by the workspace's Studio checkout.\n");
    return;
  }
  if (args[0] === "--version" || args[0] === "-v") {
    process.stdout.write(`${manifest.version}\n`);
    return;
  }
  if (values.repo && values["studio-repo"] && values.repo !== values["studio-repo"]) {
    throw new Error("--studio-repo and --repo must identify the same repository");
  }
  const initializing = args[0] === "init";
  const target = initializing && args[1] && !args[1].startsWith("-") ? args[1] : ".";
  const root = initializing ? path.resolve(target) : workspaceRoot(process.cwd());
  const studio = path.join(root, "studio");
  const requestedRepository = values["studio-repo"] ?? values.repo
    ?? process.env.CODE_STUDIO_STUDIO_REPOSITORY_URL ?? process.env.CODE_STUDIO_REPOSITORY_URL;
  let initializedDirectory = false;
  if (!existsSync(studio)) {
    if (!initializing) throw new Error("Studio checkout is missing; run code-studio init");
    if (!requestedRepository) throw new Error("Studio repository is required; pass --studio-repo <url> or set CODE_STUDIO_STUDIO_REPOSITORY_URL");
    if (existsSync(root) && readdirSync(root).length > 0 && !values.yes) {
      throw new Error("target is not empty; pass --yes to initialize it");
    }
    if (values["dry-run"]) {
      process.stdout.write(`would clone ${requestedRepository} into ${studio} and run its initializer\n`);
      return;
    }
    mkdirSync(root, { recursive: true });
    run("git", ["clone", "--", requestedRepository, studio], root);
    initializedDirectory = true;
  }
  const checkoutRoot = run("git", ["rev-parse", "--show-toplevel"], studio, true);
  if (realpathSync(checkoutRoot) !== realpathSync(studio)) throw new Error(`${studio} is not a Git checkout`);
  const actualRepository = run("git", ["remote", "get-url", "origin"], studio, true);
  if (requestedRepository && requestedRepository !== actualRepository) {
    throw new Error(`studio remote is ${actualRepository}, expected ${requestedRepository}`);
  }
  const entrypoint = path.join(studio, ENTRYPOINT);
  if (!existsSync(entrypoint)) throw new Error(`${entrypoint} is missing from the selected repository`);
  const forwarded = [...args];
  if (initializedDirectory && !values.yes) forwarded.push("--yes");
  if (!requestedRepository) forwarded.push("--repo", actualRepository);
  const result = spawnSync(process.execPath, [entrypoint, ...forwarded], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
