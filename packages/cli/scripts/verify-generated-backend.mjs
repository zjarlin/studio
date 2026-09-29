import assert from "node:assert/strict";
import { createCipheriv } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { startBackend } from "../templates/desktop/runtime.cjs";

const { values } = parseArgs({ options: {
  resources: { type: "string" }, credentials: { type: "string" },
  "upgrade-resources": { type: "string" }, "upgrade-version": { type: "string" },
} });
assert.ok(values.resources && values.credentials, "--resources and --credentials are required");
assert.equal(Boolean(values["upgrade-resources"]), Boolean(values["upgrade-version"]), "--upgrade-resources and --upgrade-version must be supplied together");
const upgradeVersion = values["upgrade-version"]?.replaceAll("_", ".");
const credentials = JSON.parse(await readFile(values.credentials, "utf8"));
const dataDirectory = await mkdtemp(path.join(tmpdir(), "studio-generated-backend-"));
let backend;
let accessToken;

function migrationHistory() {
  const db = new DatabaseSync(path.join(dataDirectory, "application.db"), { readOnly: true });
  try {
    return db.prepare("SELECT version, script, checksum, success FROM flyway_schema_history ORDER BY installed_rank").all();
  } finally { db.close(); }
}

async function request(endpoint, options = {}) {
  const response = await fetch(backend.origin + "/admin-api" + endpoint, {
    ...options,
    headers: { ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}), ...options.headers },
    signal: AbortSignal.timeout(15_000),
  });
  assert.ok(response.ok, endpoint + " HTTP " + response.status);
  return response.json();
}

function json(method, body) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function business(endpoint, options) {
  const result = await request(endpoint, options);
  assert.equal(result.code, 0, `${endpoint}: ${result.code} ${result.msg}`);
  return result.data;
}

function encrypt(value, key) {
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(key), null);
  return Buffer.concat([cipher.update(value, "utf8"), cipher.final()]).toString("base64");
}

async function login() {
  const challenge = await request("/system/captcha/get", json("POST", { captchaType: "blockPuzzle" }));
  assert.equal(challenge.repCode, "0000");
  const { token, secretKey } = challenge.repData;
  // 只读取本脚本新建的隔离测试库，作为验证码测试答案；仍经过 check、一次性证明和真实密码认证。
  const db = new DatabaseSync(path.join(dataDirectory, "application.db"), { readOnly: true });
  let point;
  try {
    const row = db.prepare("SELECT cache_value FROM platform_cache_entry WHERE namespace = 'behavior-captcha' AND cache_key LIKE ?").get("%" + token);
    assert.ok(row, "captcha challenge must be persisted in SQLite");
    const answer = JSON.parse(row.cache_value);
    point = JSON.stringify({ x: answer.x, y: answer.y });
  } finally { db.close(); }
  const checked = await request("/system/captcha/check", json("POST", { captchaType: "blockPuzzle", token, pointJson: encrypt(point, secretKey) }));
  assert.equal(checked.repCode, "0000");
  const result = await business("/system/auth/login", json("POST", {
    ...credentials, captchaVerification: encrypt(token + "---" + point, secretKey),
  }));
  assert.ok(result.accessToken);
  accessToken = result.accessToken;
}

try {
  backend = await startBackend(values.resources, dataDirectory);
  assert.equal((await request("/system/user/page?pageNo=1&pageSize=10")).code, 401);
  await login();
  const permissions = await business("/system/auth/get-permission-info");
  assert.ok(permissions.roles.includes("super_admin"));
  assert.ok(permissions.menus.length > 0);
  console.log("Real SQLite login, captcha and permission menus passed.");

  const input = { category: "desktop-test", key: "desktop.probe", name: "Desktop probe", type: 1, visible: true, value: "before" };
  const created = await business("/infra/config/create", json("POST", input));
  const id = typeof created === "object" ? created.id : created;
  assert.ok(id);
  assert.equal((await business("/infra/config/get?id=" + id)).value, "before");
  await business("/infra/config/update", json("PUT", { ...input, id, value: "persisted" }));
  assert.equal((await business("/infra/config/get?id=" + id)).value, "persisted");

  const content = "Studio SQLite desktop attachment\n";
  const form = new FormData();
  form.set("file", new Blob([content], { type: "text/plain" }), "desktop.txt");
  form.set("directory", "desktop-test");
  const uploaded = await business("/infra/file/upload-with-id", { method: "POST", body: form });
  assert.ok(uploaded.id);
  const download = () => fetch(backend.origin + "/admin-api/infra/file/content/" + uploaded.id, { headers: { Authorization: "Bearer " + accessToken } });
  assert.equal(await (await download()).text(), content);
  console.log("Authenticated CRUD and local attachment round trip passed.");

  const originalHistory = migrationHistory();
  if (upgradeVersion) assert.ok(!originalHistory.some((row) => row.version === upgradeVersion), "upgrade migration must not be present in the original application");
  await backend.stop();
  backend = undefined;
  const nextResources = values["upgrade-resources"] ?? values.resources;
  backend = await startBackend(nextResources, dataDirectory);
  // 同一持久 JWT 密钥和真实文件库，原令牌及业务记录均应跨进程重启可用。
  assert.equal((await business("/infra/config/get?id=" + id)).value, "persisted");
  assert.equal(await (await download()).text(), content);
  if (upgradeVersion) {
    const upgradedHistory = migrationHistory();
    assert.deepEqual(upgradedHistory.slice(0, originalHistory.length), originalHistory, "upgrade must preserve applied migration checksums");
    assert.equal(upgradedHistory.filter((row) => row.version === upgradeVersion && row.success === 1).length, 1);
    await login();
    assert.ok((await business("/system/auth/get-permission-info")).roles.includes("super_admin"));
    await backend.stop();
    backend = undefined;
    backend = await startBackend(nextResources, dataDirectory);
    assert.deepEqual(migrationHistory(), upgradedHistory, "upgraded application restart must not replay migrations");
    assert.equal((await business("/infra/config/get?id=" + id)).value, "persisted");
    assert.equal(await (await download()).text(), content);
    console.log("Versioned upgrade " + upgradeVersion + ", existing credentials, data and attachment preservation passed.");
  }
  await business("/infra/config/delete?id=" + id, { method: "DELETE" });
  console.log("Restart persistence, token continuity and delete passed.");
  console.log("Verification data: " + dataDirectory);
} catch (error) {
  console.error("Verification failed; data and backend.log: " + dataDirectory);
  throw error;
} finally {
  await backend?.stop();
}
