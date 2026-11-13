import assert from "node:assert/strict";
import test from "node:test";
// 仓库内的一致性守卫（只在源码仓库跑，发布的 tarball 里不含 test/）：
// CLI 自带一份登录契约（src/login.js）供「独立安装 + init 出来的工作区」使用，
// 浏览器半边用 @zjarlin/config-center。两份必须逐字节等价，否则 CLI 接受的配置
// 会被前端归一化成另一个样子 —— 这类漂移只有在这里对拍才能发现。
import * as cli from "../src/login.js";
import * as center from "../../config-center/src/login.mjs";

test("CLI login contract matches the shared config-center contract", () => {
  assert.deepEqual({ ...cli.DEFAULT_LOGIN_CONFIGURATION }, { ...center.DEFAULT_LOGIN_CONFIGURATION });
  assert.deepEqual(Object.keys(cli.DEFAULT_LOGIN_CONFIGURATION), Object.keys(center.DEFAULT_LOGIN_CONFIGURATION));
});

test("normalization agrees field by field, including damaged input", () => {
  const samples = [
    undefined,
    null,
    {},
    { layout: "centered" },
    { layout: "bogus", panelPosition: "left", backgroundOverlay: 2 },
    { backgroundColor: "#ABC123", backgroundImage: "data:image/png;base64,AAA=" },
    { backgroundImage: "javascript:alert(1)", heroImage: "http://user:pass@example.test/a.png" },
    { showTenant: "true", rememberAccount: 0, footer: "x".repeat(2001) },
    { heroTitle: "标题\u0001坏", formDescription: "" },
  ];
  for (const sample of samples) {
    assert.deepEqual(
      cli.normalizeLoginConfiguration(sample),
      center.normalizeLoginConfiguration(sample),
      `normalize diverged for ${JSON.stringify(sample)}`,
    );
  }
});

test("validation rejects the same inputs with the same messages", () => {
  for (const sample of [{ unknown: 1 }, { layout: "bogus" }, [], null, "x"]) {
    let cliError;
    let centerError;
    try { cli.validateLoginConfiguration(sample); } catch (error) { cliError = error.message; }
    try { center.validateLoginConfiguration(sample); } catch (error) { centerError = error.message; }
    assert.equal(cliError, centerError, `validation diverged for ${JSON.stringify(sample)}`);
    assert.ok(cliError, "invalid input must be rejected");
  }
});
