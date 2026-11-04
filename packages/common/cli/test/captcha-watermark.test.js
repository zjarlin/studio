import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { main } from "../src/cli.js";
import { moduleScaffolds } from "../src/workspace.js";

function workspace(t) {
  const root = mkdtempSync(path.join(tmpdir(), "captcha-watermark-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function run(root, ...args) {
  const command = args[0] === "init" ? [...args, "--skip-studio", "--infra", "published"] : args;
  return main(command, { cwd: root, env: { CODE_STUDIO_LAYOUT: "legacy" }, output: () => {} });
}

function watermark(root, name) {
  const source = readFileSync(path.join(root, "apps", name, "src/main/resources/config/common.yaml"), "utf8");
  return parse(source).app.captcha.waterMark;
}

test("captcha watermark follows application branding and explicit values only affect the new application", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--app", "first", "--app-title", "示例管理后台");
  assert.equal(watermark(root, "first"), "$CAPTCHA_WATER_MARK:示例管理后台");
  const custom = '安全 "验证": #入口 \\ $value {{APPLICATION_ID}}';
  await run(root, "add", "app", "custom", "--captcha-watermark", custom);
  assert.equal(watermark(root, "custom"), `$CAPTCHA_WATER_MARK:${custom}`);
  await run(root, "add", "app", "hidden", "--frontend", "none", "--captcha-watermark", "");
  assert.equal(watermark(root, "hidden"), "$CAPTCHA_WATER_MARK:");
  await run(root, "add", "app", "inherited");
  assert.equal(watermark(root, "inherited"), "$CAPTCHA_WATER_MARK:示例管理后台");
});

test("source and published host rendering preserve watermark defaults and YAML escaping", () => {
  for (const mode of ["source", "published"]) {
    const root = "/example";
    const app = moduleScaffolds(root, "app", ["demo"], { mode, platformVersion: "2026.08.28" })[0];
    const source = app.files.get(path.join(app.directory, "src/main/resources/config/common.yaml"));
    assert.equal(parse(source).app.captcha.waterMark, "$CAPTCHA_WATER_MARK:demo");
  }
});

test("invalid placement and control characters fail before writes; dry runs do not mutate", async (t) => {
  const root = workspace(t);
  for (const args of [
    ["init", "--captcha-watermark", "安全验证"],
    ["add", "library", "test", "--captcha-watermark", "安全验证"],
    ["init", "--app", "demo", "--captcha-watermark", "line\nbreak"],
  ]) {
    await assert.rejects(run(root, ...args), /captcha-watermark/);
    assert.deepEqual(readdirSync(root), []);
  }
  await run(root, "init", "--app", "demo", "--captcha-watermark", "安全验证", "--dry-run");
  assert.deepEqual(readdirSync(root), []);
});
