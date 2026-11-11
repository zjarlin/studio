import assert from "node:assert/strict";
import test from "node:test";
import { teamcityScaffoldFiles } from "../src/teamcity-scaffold.js";

// 新建应用一开始就必须带门禁：门禁只在「已经存在的应用」里补上是补不齐的，
// 下一个应用生成时又会漏掉同一条约束。
function frontendSettings(files) {
  const entry = files.find(([file]) => file.endsWith("-frontend/settings.kts"));
  assert.ok(entry, "缺少前端流水线 settings.kts");
  return entry[1];
}

test("前端流水线为新建应用生成功能包门禁与 submodule pin 校验", () => {
  const settings = frontendSettings(teamcityScaffoldFiles("/tmp/app", "orders"));
  assert.match(settings, /node studio\/scripts\/feature-package-check\/cli\.mjs/);
  assert.match(settings, /bash studio\/scripts\/verify-submodule-pin\.sh/);
});

test("门禁步骤排在前端构建之前", () => {
  const settings = frontendSettings(teamcityScaffoldFiles("/tmp/app", "orders"));
  const gate = settings.indexOf("feature-package-check/cli.mjs");
  const build = settings.indexOf("npm run build");
  assert.ok(gate > 0 && build > 0, "门禁或构建步骤缺失");
  assert.ok(gate < build, "门禁必须在构建之前执行，否则构建产物已经生成");
});

test("dev 与 prod 两条前端流水线都带门禁", () => {
  const settings = frontendSettings(teamcityScaffoldFiles("/tmp/app", "orders"));
  // 两个 BuildType 各有一份步骤定义，脚本必须出现两次。
  const matches = settings.match(/feature-package-check\/cli\.mjs/g) ?? [];
  assert.equal(matches.length, 2, `期望 dev/prod 各一处，实际 ${matches.length} 处`);
});

test("legacy 布局同样带门禁（脚本路径仍相对仓库根）", () => {
  const settings = frontendSettings(
    teamcityScaffoldFiles("/tmp/app", "orders", { relativeModule: "apps/orders" }),
  );
  assert.match(settings, /node studio\/scripts\/feature-package-check\/cli\.mjs/);
});
