import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { metadataPipelineFiles } from "../src/pipeline-metadata.js";

const options = { root: "/workspace", relativeModule: "apps/demo", applicationId: "demo", studioUrl: "http://localhost" };

function metadataFetcher(files, code = 0) {
  return async (url) => ({ ok: true, json: async () => ({ code, msg: "denied", data: url.includes("/list")
    ? [{ id: 17, applicationCode: "demo" }]
    : { applicationId: "demo", files } }) });
}

test("database preview uses the authorized Studio endpoint and selects deployment files", async () => {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers.authorization]);
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ code: 0, data: request.url.endsWith("/list")
      ? [{ id: 17, applicationCode: "demo" }]
      : { applicationId: "demo", files: [
        { filePath: "module.yaml", content: "module" },
        { filePath: ".teamcity-demo/docker-compose.yml", content: "compose from metadata" },
        { filePath: ".teamcity-demo/nginx.conf", content: "nginx from metadata" },
      ] } }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const files = await metadataPipelineFiles({ ...options, studioUrl: `http://127.0.0.1:${server.address().port}`, token: "test-token" });
    assert.deepEqual(files.map(([name]) => path.basename(name)), ["docker-compose.yml", "nginx.conf"]);
    assert.deepEqual(requests, [
      ["POST", "/studio/api/lowcode/application/list", "Bearer test-token"],
      ["GET", "/studio/api/lowcode/application/preview?id=17", "Bearer test-token"],
    ]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("metadata failures and paths escaping the deployment directory fail closed", async () => {
  await assert.rejects(metadataPipelineFiles({ ...options, fetcher: metadataFetcher([], 401) }), /denied/);
  await assert.rejects(metadataPipelineFiles({ ...options, fetcher: metadataFetcher([
    { filePath: ".teamcity-demo/../../module.yaml", content: "bad" },
  ]) }), /invalid deployment metadata path/);
  await assert.rejects(metadataPipelineFiles({ ...options, fetcher: metadataFetcher([]) }), /no docker-compose/);
});

test("CLI fills missing metadata files and preserves custom deployment files on repeated runs", async () => {
  const { main } = await import("../src/cli.js");
  const { mkdtemp, mkdir, writeFile, readFile, rm, access } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const root = await mkdtemp(path.join(tmpdir(), "deployment-metadata-"));
  const directory = path.join(root, "apps/demo/.teamcity-demo");
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ code: 0, data: request.url.endsWith("/list")
      ? [{ id: 17, applicationCode: "demo" }]
      : { applicationId: "demo", files: [
        { filePath: ".teamcity-demo/settings.kts", content: "metadata settings" },
        { filePath: ".teamcity-demo/docker-compose.yml", content: "metadata compose" },
        { filePath: ".teamcity-demo/nginx.conf", content: "metadata nginx" },
      ] } }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(root, "project.yaml"), "modules:\n  - ./apps/demo\n");
    await writeFile(path.join(root, "apps/demo/module.yaml"), "product: jvm/app\n");
    await writeFile(path.join(directory, "settings.kts"), "custom settings");
    const args = ["generate", "pipeline", "demo", "--studio-url", `http://127.0.0.1:${server.address().port}`];
    const context = { cwd: root, env: { CODE_STUDIO_LAYOUT: "legacy" }, output: () => {} };
    await main([...args, "--dry-run"], context);
    await assert.rejects(access(path.join(directory, "docker-compose.yml")));
    await main(args, context);
    assert.equal(await readFile(path.join(directory, "docker-compose.yml"), "utf8"), "metadata compose");
    await writeFile(path.join(directory, "docker-compose.yml"), "custom compose");
    await writeFile(path.join(directory, "nginx.conf"), "custom nginx");
    await main(args, context);
    assert.equal(await readFile(path.join(directory, "settings.kts"), "utf8"), "custom settings");
    assert.equal(await readFile(path.join(directory, "docker-compose.yml"), "utf8"), "custom compose");
    assert.equal(await readFile(path.join(directory, "nginx.conf"), "utf8"), "custom nginx");
    await rm(path.join(directory, "docker-compose.yml"));
    await main(args, context);
    assert.equal(await readFile(path.join(directory, "docker-compose.yml"), "utf8"), "metadata compose");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
