const schemaVersion = 1;
const maxRows = 50;
const headerNamePattern = /^[A-Za-z0-9!#$%&'*+.^_|~-]+$/;

export const REQUEST_METHODS = ["GET", "POST", "PUT", "DELETE"];

export class RequestConfigError extends Error {
  constructor(key) {
    super(key);
    this.name = "RequestConfigError";
    this.key = key;
  }
}

function requireValue(condition, key) {
  if (!condition) {
    throw new RequestConfigError(key);
  }
}

export function createConfigInput() {
  return {
    name: "",
    method: "GET",
    url: "",
    headers: [],
    params: [],
    bodyText: "",
  };
}

export function createSeedState() {
  return { version: schemaVersion, configs: [] };
}

function nextId(state) {
  const ids = new Set(state.configs.map((config) => config.id));
  let index = state.configs.length + 1;
  while (ids.has(`config-${index}`)) index += 1;
  return `config-${index}`;
}

function normalizeRows(rows, key, header = false) {
  requireValue(Array.isArray(rows) && rows.length <= maxRows, key);
  const seen = new Set();
  return rows.map((row) => {
    requireValue(row && typeof row === "object", key);
    const name = String(row.key ?? "").trim();
    const value =
      typeof row.value === "string" ? row.value : String(row.value ?? "");
    requireValue(
      name.length > 0 && !/[\r\n\0]/.test(name) && !/[\r\n\0]/.test(value),
      key,
    );
    requireValue(!header || headerNamePattern.test(name), key);
    const identity = name.toLocaleLowerCase();
    // 请求头同名无意义；Query 参数允许同名多值，由 buildRequestOptions 合并成数组。
    requireValue(!header || !seen.has(identity), key);
    seen.add(identity);
    return { key: name, value };
  });
}

function normalizeInput(input) {
  requireValue(
    input && typeof input === "object",
    "axiosConfig.errors.formInvalid",
  );
  const name = String(input.name ?? "").trim();
  const method = String(input.method ?? "").toUpperCase();
  const url = String(input.url ?? "").trim();
  const bodyText = String(input.bodyText ?? "");
  requireValue(
    name.length > 0 && name.length <= 60,
    "axiosConfig.errors.nameRequired",
  );
  requireValue(
    REQUEST_METHODS.includes(method),
    "axiosConfig.errors.methodInvalid",
  );
  requireValue(
    url.startsWith("/") &&
      !url.startsWith("//") &&
      !url.includes("://") &&
      !url.includes("?") &&
      !url.includes("#") &&
      !/\s/.test(url) &&
      url.length <= 500 &&
      !url.split("/").includes(".."),
    "axiosConfig.errors.urlInvalid",
  );
  const headers = normalizeRows(
    input.headers,
    "axiosConfig.errors.headerInvalid",
    true,
  );
  const params = normalizeRows(input.params, "axiosConfig.errors.paramInvalid");
  let body;
  if (bodyText.trim()) {
    requireValue(method !== "GET", "axiosConfig.errors.bodyNotAllowed");
    try {
      body = JSON.parse(bodyText);
    } catch {
      throw new RequestConfigError("axiosConfig.errors.bodyInvalid");
    }
  }
  return { fields: { name, method, url, headers, params, bodyText }, body };
}

export function validateStoredState(state) {
  const key = "axiosConfig.errors.storageInvalid";
  requireValue(
    state &&
      typeof state === "object" &&
      state.version === schemaVersion &&
      Array.isArray(state.configs),
    key,
  );
  const ids = new Set();
  const names = new Set();
  const configs = state.configs.map((config) => {
    requireValue(config && typeof config === "object", key);
    requireValue(
      typeof config.id === "string" &&
        config.id.length > 0 &&
        !ids.has(config.id),
      key,
    );
    requireValue(
      typeof config.updatedAt === "string" &&
        Number.isFinite(Date.parse(config.updatedAt)),
      key,
    );
    let fields;
    try {
      fields = normalizeInput(config).fields;
    } catch {
      throw new RequestConfigError(key);
    }
    const identity = fields.name.toLocaleLowerCase();
    requireValue(!names.has(identity), key);
    ids.add(config.id);
    names.add(identity);
    return { ...fields, id: config.id, updatedAt: config.updatedAt };
  });
  return { version: schemaVersion, configs };
}

export function saveConfig(state, input, configId = null, now = new Date()) {
  const current = validateStoredState(state);
  const { fields } = normalizeInput(input);
  const identity = fields.name.toLocaleLowerCase();
  requireValue(
    !current.configs.some(
      (config) =>
        config.id !== configId && config.name.toLocaleLowerCase() === identity,
    ),
    "axiosConfig.errors.nameDuplicate",
  );
  if (configId !== null) {
    requireValue(
      current.configs.some((config) => config.id === configId),
      "axiosConfig.errors.notFound",
    );
  }
  const id = configId ?? nextId(current);
  const updatedAt = (now instanceof Date ? now : new Date(now)).toISOString();
  const configs = configId
    ? current.configs.map((config) =>
        config.id === configId ? { ...fields, id, updatedAt } : config,
      )
    : [...current.configs, { ...fields, id, updatedAt }];
  return { state: { version: schemaVersion, configs }, id };
}

export function deleteConfig(state, configId) {
  const current = validateStoredState(state);
  requireValue(
    current.configs.some((config) => config.id === configId),
    "axiosConfig.errors.notFound",
  );
  return {
    version: schemaVersion,
    configs: current.configs.filter((config) => config.id !== configId),
  };
}

export function readState(storage, key) {
  const raw = storage.getItem(key);
  if (raw === null) {
    return createSeedState();
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RequestConfigError("axiosConfig.errors.storageInvalid");
  }
  return validateStoredState(parsed);
}

export function writeState(storage, key, state) {
  storage.setItem(key, JSON.stringify(validateStoredState(state)));
}

export function buildRequestOptions(input) {
  const { fields, body } = normalizeInput(input);
  const headers = Object.create(null);
  for (const { key, value } of fields.headers) {
    headers[key] = value;
  }
  const params = Object.create(null);
  for (const { key, value } of fields.params) {
    const previous = params[key];
    if (previous === undefined) {
      params[key] = value;
    } else if (Array.isArray(previous)) {
      params[key] = [...previous, value];
    } else {
      params[key] = [previous, value];
    }
  }
  return {
    url: fields.url,
    mode: "api",
    headers,
    params,
    ...(body === undefined ? {} : { data: body }),
  };
}
