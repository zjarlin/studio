import test from "node:test";
import assert from "node:assert/strict";
import {
  REQUEST_METHODS,
  buildRequestOptions,
  createConfigInput,
  createSeedState,
  deleteConfig,
  readState,
  saveConfig,
  validateStoredState,
  writeState,
} from "../frontend/model.mjs";

const now = new Date("2026-01-01T00:00:00.000Z");

function input(overrides = {}) {
  return {
    ...createConfigInput(),
    name: "用户列表",
    url: "/system/user/page",
    ...overrides,
  };
}

function memory() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, value),
  };
}

function errorKeyOf(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error.key ?? null;
  }
}

test("空配置状态与默认表单", () => {
  assert.deepEqual(createSeedState(), { version: 1, configs: [] });
  assert.deepEqual(createConfigInput(), {
    name: "",
    method: "GET",
    url: "",
    headers: [],
    params: [],
    bodyText: "",
  });
  assert.deepEqual(REQUEST_METHODS, ["GET", "POST", "PUT", "DELETE"]);
});

test("保存、编辑、删除多套配置", () => {
  const first = saveConfig(createSeedState(), input(), null, now);
  assert.equal(first.id, "config-1");
  assert.equal(first.state.configs[0].updatedAt, now.toISOString());

  const second = saveConfig(
    first.state,
    input({ name: "角色列表" }),
    null,
    now,
  );
  assert.equal(second.id, "config-2");
  assert.equal(second.state.configs.length, 2);

  const edited = saveConfig(
    second.state,
    input({ name: "用户列表（分页）", method: "POST" }),
    "config-1",
    now,
  );
  assert.equal(edited.id, "config-1");
  assert.equal(edited.state.configs[0].name, "用户列表（分页）");
  assert.equal(edited.state.configs[0].method, "POST");

  const remaining = deleteConfig(edited.state, "config-2");
  assert.equal(remaining.configs.length, 1);
  assert.equal(
    errorKeyOf(() => deleteConfig(remaining, "missing")),
    "axiosConfig.errors.notFound",
  );
  assert.equal(
    errorKeyOf(() =>
      saveConfig(remaining, input({ name: "角色列表" }), null, now),
    ),
    null,
  );
  assert.equal(
    errorKeyOf(() =>
      saveConfig(remaining, input({ name: "用户列表（分页）" }), null, now),
    ),
    "axiosConfig.errors.nameDuplicate",
  );
  assert.equal(
    errorKeyOf(() =>
      saveConfig(
        remaining,
        input({ name: "用户列表（分页）", method: "PUT" }),
        "config-1",
        now,
      ),
    ),
    null,
  );
});

test("本地存储往返、空值与损坏数据", () => {
  const storage = memory();
  assert.deepEqual(readState(storage, "key"), createSeedState());

  const { state } = saveConfig(createSeedState(), input(), null, now);
  writeState(storage, "key", state);
  assert.deepEqual(readState(storage, "key"), state);

  storage.setItem("key", "{bad json");
  assert.equal(
    errorKeyOf(() => readState(storage, "key")),
    "axiosConfig.errors.storageInvalid",
  );

  storage.setItem("key", JSON.stringify({ version: 2, configs: [] }));
  assert.equal(
    errorKeyOf(() => readState(storage, "key")),
    "axiosConfig.errors.storageInvalid",
  );
  assert.equal(
    errorKeyOf(() =>
      validateStoredState({ version: 1, configs: [{ id: "x" }] }),
    ),
    "axiosConfig.errors.storageInvalid",
  );
});

test("表单校验覆盖路径、请求头、参数与请求体", () => {
  const cases = [
    [input({ name: "  " }), "axiosConfig.errors.nameRequired"],
    [input({ method: "PATCH" }), "axiosConfig.errors.methodInvalid"],
    [
      input({ url: "https://example.com/api" }),
      "axiosConfig.errors.urlInvalid",
    ],
    [input({ url: "/system/../secret" }), "axiosConfig.errors.urlInvalid"],
    [input({ url: "/system/user?pageNo=1" }), "axiosConfig.errors.urlInvalid"],
    [
      input({ headers: [{ key: "Bad Header", value: "x" }] }),
      "axiosConfig.errors.headerInvalid",
    ],
    [
      input({
        headers: [
          { key: "X-Test", value: "a" },
          { key: "x-test", value: "b" },
        ],
      }),
      "axiosConfig.errors.headerInvalid",
    ],
    [
      input({ params: [{ key: "", value: "x" }] }),
      "axiosConfig.errors.paramInvalid",
    ],
    [input({ bodyText: '{"a":1}' }), "axiosConfig.errors.bodyNotAllowed"],
    [
      input({ method: "POST", bodyText: "{oops" }),
      "axiosConfig.errors.bodyInvalid",
    ],
  ];
  for (const [value, key] of cases) {
    assert.equal(
      errorKeyOf(() => buildRequestOptions(value)),
      key,
    );
  }
});

test("请求选项组装：请求头、重复 query、JSON 请求体", () => {
  const options = buildRequestOptions(
    input({
      method: "POST",
      headers: [{ key: "X-Token", value: "abc" }],
      params: [
        { key: "tag", value: "a" },
        { key: "tag", value: "b" },
        { key: "pageNo", value: "1" },
      ],
      bodyText: '{"pageNo":1}',
    }),
  );
  assert.equal(options.url, "/system/user/page");
  assert.equal(options.mode, "api");
  assert.deepEqual({ ...options.headers }, { "X-Token": "abc" });
  assert.deepEqual({ ...options.params }, { tag: ["a", "b"], pageNo: "1" });
  assert.deepEqual(options.data, { pageNo: 1 });
  assert.equal("data" in buildRequestOptions(input()), false);
});
