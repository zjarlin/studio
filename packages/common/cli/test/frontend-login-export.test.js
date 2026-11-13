import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveLoginAssets, resolveLoginDefaults } from "../src/frontend-login.js";
// 导出能力随登录页一起在功能包里：CLI 测试直接读包源码，证明「浏览器导出的 JSON 能被 CLI 导入」。
import { exportLoginConfiguration } from "../../feature-login/src/export.mjs";

test("browser export of generated public assets round trips through CLI from another directory", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "studio-login-export-"));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';
  try {
    const exported = await exportLoginConfiguration({
      backgroundType: "image",
      backgroundImage: "/login-background.svg",
      heroImage: "/login-hero.svg",
      layout: "centered",
      formTitle: "可移植登录页",
      showTenant: true,
    }, {
      pageUrl: "https://admin.example.test/custom/login",
      resolveAssetUrl: (value) => `/custom/${value.replace(/^\/+/, "")}`,
      fetchAsset: async () => new Response(svg, { headers: { "content-type": "image/svg+xml" } }),
    });
    const file = path.join(root, "login.json");
    writeFileSync(file, JSON.stringify(exported));
    const imported = resolveLoginDefaults(undefined, { "login-config": file }, path.parse(root).root);
    const assets = resolveLoginAssets({ template: "admin", defaults: { login: imported } }, root);
    assert.equal(imported.layout, "centered");
    assert.equal(imported.formTitle, "可移植登录页");
    assert.equal(imported.showTenant, true);
    assert.deepEqual(assets.map(({ field, fileName, content }) => ({ field, fileName, image: content.toString() })), [
      { field: "backgroundImage", fileName: "login-background.svg", image: svg },
      { field: "heroImage", fileName: "login-hero.svg", image: svg },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
