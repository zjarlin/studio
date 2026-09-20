import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { main } from "../src/cli.js";
import { resolveFrontendConfig } from "../src/frontend.js";

function workspace(t) {
  const root = mkdtempSync(path.join(tmpdir(), "admin-scaffold-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function run(root, ...args) {
  const output = [];
  return main(args, { cwd: root, env: {}, output: (line) => output.push(line) }).then(() => output.join("\n"));
}

function readConfig(root, app = "example") {
  return JSON.parse(readFileSync(path.join(root, "apps", app, "ui", "app.config.json"), "utf8"));
}

test("init --app generates a configurable Yudao host and both example pages", async (t) => {
  const root = workspace(t);
  const title = '示例 "应用" <管理> \\ 名称';
  await run(root, "init", "--skip-studio", "--app", "example", "--app-title", title,
    "--theme-color", "#1677ff", "--ui-base", "/console/", "--api-base", "https://example.invalid/admin-api");
  const config = readConfig(root);
  assert.equal(config.title, title);
  assert.equal(config.themeColor, "#1677ff");
  assert.equal(config.basePath, "/console/");
  assert.equal(config.apiBase, "https://example.invalid/admin-api");
  assert.equal(config.appId, "example");
  for (const file of ["package.json", "src/pages/examples/crud.vue", "src/pages/examples/tree-table.vue", "public/logo.svg", "LICENSE"]) {
    assert.ok(existsSync(path.join(root, "apps/example/ui", file)), file);
  }
  assert.ok(existsSync(path.join(root, "lib/example-lib/module.yaml")));
  assert.equal(existsSync(path.join(root, ".run/Code Studio - Create Application.run.xml")), false);
});

test("workspace defaults are inherited, add app overrides stay local, and none opts out", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--theme-color", "#123456");
  await run(root, "add", "app", "first", "--app-title", "首个应用");
  await run(root, "add", "app", "second");
  await run(root, "add", "app", "backend", "--frontend", "none");
  assert.equal(readConfig(root, "first").title, "首个应用");
  assert.equal(readConfig(root, "second").title, "second");
  assert.equal(readConfig(root, "second").themeColor, "#123456");
  assert.equal(existsSync(path.join(root, "apps/backend/ui")), false);
});

test("init and add app dry runs enumerate frontend output without mutation", async (t) => {
  const root = workspace(t);
  const preview = await run(root, "init", "--skip-studio", "--dry-run", "--app", "example");
  assert.match(preview, /would write .*ui.*app.config.json/);
  assert.match(preview, /would write .*tree-table.vue/);
  assert.deepEqual(readdirSync(root), []);
  await run(root, "init", "--skip-studio");
  await run(root, "add", "app", "example", "--dry-run");
  assert.equal(existsSync(path.join(root, "apps")), false);
});

test("logo files are copied into workspace defaults and each generated host", async (t) => {
  const root = workspace(t);
  const imageDirectory = workspace(t);
  const image = path.join(imageDirectory, "brand.png");
  const content = Buffer.from([137, 80, 78, 71, 0, 255, 1, 2]);
  writeFileSync(image, content);
  await run(root, "init", "--skip-studio", "--app", "example", "--app-logo", image);
  rmSync(image);
  await run(root, "add", "app", "second");
  assert.equal(readConfig(root).logo, "/app-logo.png");
  assert.deepEqual(readFileSync(path.join(root, "apps/second/ui/public/app-logo.png")), content);
});

test("reinitialization preserves customized application files and duplicate app fails before writes", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--app", "example");
  const file = path.join(root, "apps/example/ui/src/pages/examples/crud.vue");
  writeFileSync(file, "<template>用户的修改</template>\n");
  await run(root, "init", "--yes", "--skip-studio");
  assert.equal(readFileSync(file, "utf8"), "<template>用户的修改</template>\n");
  const before = readFileSync(path.join(root, ".code-studio/frontend.json"), "utf8");
  await assert.rejects(run(root, "init", "--yes", "--skip-studio", "--app", "example", "--app-title", "覆盖"), /already exists|not empty/);
  assert.equal(readFileSync(path.join(root, ".code-studio/frontend.json"), "utf8"), before);
});

test("invalid configuration and option placement fail before writing", async (t) => {
  const root = workspace(t);
  for (const args of [
    ["init", "--skip-studio", "--frontend", "unknown"],
    ["init", "--skip-studio", "--theme-color", "red"],
    ["init", "--skip-studio", "--ui-base", "//evil.invalid"],
    ["init", "--skip-studio", "--api-base", "javascript:alert(1)"],
    ["init", "--skip-studio", "--app-logo", "./missing.png"],
    ["init", "--skip-studio", "--app-title", ""],
    ["add", "library", "sample", "--frontend", "yudao"],
    ["doctor", "--app", "example"],
  ]) {
    await assert.rejects(run(root, ...args));
    assert.deepEqual(readdirSync(root), []);
  }
});

test("nonempty host directories and malformed stored defaults are protected", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio");
  const directory = path.join(root, "apps/example/ui");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "README.md"), "existing frontend");
  await assert.rejects(run(root, "add", "app", "example"), /already exists|not empty/);
  assert.equal(existsSync(path.join(root, "lib/example-lib")), false);
  writeFileSync(path.join(root, ".code-studio/frontend.json"), '{"formatVersion":2}');
  assert.throws(() => resolveFrontendConfig(root), /formatVersion/);
});

test("published infrastructure also scaffolds the frontend independently", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--infra", "published", "--app", "example");
  assert.equal(readConfig(root).template, "yudao");
  assert.match(readFileSync(path.join(root, "apps/example/module.yaml"), "utf8"), /bom: \$libs\.addzero\.platform\.bom/);
});

test("init app contributor and module-name conflicts fail before changing workspace defaults", async (t) => {
  for (const existing of ["orders", "shared/orders"]) {
    const root = workspace(t);
    await run(root, "init", "--skip-studio", "--frontend", "none", "--app-title", "Before");
    await run(root, "add", "library", existing);
    const file = path.join(root, ".code-studio/frontend.json");
    const before = readFileSync(file, "utf8");
    await assert.rejects(run(root, "init", "--skip-studio", "--app", "orders", "--app-title", "After"), /already exists/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(path.join(root, "apps/orders")), false);
  }
});
