import assert from "node:assert/strict";
import test from "node:test";
import { assertProjectDirectory, generateFrontend, parseGenerateArguments } from "../src/frontend-generate.js";

test("generate frontend 参数解析要求应用与模型代码并去重", () => {
  assert.deepEqual(
    parseGenerateArguments(["--application", "demo", "notice", "notice", "post"]),
    { applicationCode: "demo", modelCodes: ["notice", "post"] },
  );
  assert.throws(() => parseGenerateArguments(["notice"]), /--application/);
  assert.throws(() => parseGenerateArguments(["--application", "demo"]), /模型代码/);
});

test("generate frontend 只接受应用自己的 src/views 目录", () => {
  assert.doesNotThrow(() =>
    assertProjectDirectory({ applicationCode: "demo", frontendSourceDirectory: "/w/apps/demo/ui/src/views" }, "/w/apps/demo/ui"),
  );
  assert.throws(
    () => assertProjectDirectory({ applicationCode: "demo", frontendSourceDirectory: "/w/other/src/views" }, "/w/apps/demo/ui"),
    /前端源码根目录/,
  );
  assert.throws(() => assertProjectDirectory({ applicationCode: "demo" }, "/w"), /未配置前端源码根目录/);
});

test("generate frontend 通过 Studio API 解析应用并回传生成结果", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, method: init.method });
    if (url.endsWith("/application/list")) {
      return Response.json({ code: 0, data: [{ id: 7, applicationCode: "demo", frontendSourceDirectory: "/w/apps/demo/ui/src/views" }] });
    }
    return Response.json({ code: 0, data: { createdFiles: ["generated/Notice/index.vue"], skippedDirectories: [], menuMigration: "/w/menu.sql" } });
  };
  const result = await generateFrontend({
    application: "demo",
    modelCodes: ["notice"],
    cwd: "/w/apps/demo/ui",
    studioUrl: "http://127.0.0.1:48087/",
    fetcher,
  });
  assert.deepEqual(result.createdFiles, ["generated/Notice/index.vue"]);
  assert.equal(calls[1].url, "http://127.0.0.1:48087/studio/api/lowcode/application/generate-frontend");
  assert.match(calls[1].method, /POST/);
});

test("generate frontend 对未知应用与 Studio 错误码报错", async () => {
  await assert.rejects(
    generateFrontend({
      application: "missing",
      modelCodes: ["notice"],
      cwd: "/w",
      studioUrl: "http://127.0.0.1:48087",
      fetcher: async () => Response.json({ code: 0, data: [] }),
    }),
    /不存在应用/,
  );
  await assert.rejects(
    generateFrontend({
      application: "demo",
      modelCodes: ["notice"],
      cwd: "/w/apps/demo/ui",
      studioUrl: "http://127.0.0.1:48087",
      fetcher: async (url) =>
        url.endsWith("/application/list")
          ? Response.json({ code: 0, data: [{ id: 7, applicationCode: "demo", frontendSourceDirectory: "/w/apps/demo/ui/src/views" }] })
          : Response.json({ code: 400, msg: "模型不存在" }),
    }),
    /模型不存在/,
  );
});
