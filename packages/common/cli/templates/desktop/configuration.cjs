const fs = require("node:fs");
const path = require("node:path");

/**
 * 极简 `.env` 解析：桌面打包链路不该为读一个文件多装 dotenv。
 *
 * 只支持 Vite 用到的三种形态：裸值、单/双引号（双引号内 `\n` 之类还原）、
 * 以及 `${NAME}` 展开（`.env` 里常见 `VITE_API_BASE=${VITE_BASE_URL}/admin-api`）。
 */
function parseEnv(source, base = process.env) {
  const values = {};
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(index + 1).trim();
    if (/^"(?:[^"\\]|\\.)*"$/.test(value)) {
      value = value.slice(1, -1).replace(/\\(.)/g, (_, character) =>
        character === "n" ? "\n" : character === "r" ? "\r" : character);
    } else if (/^'(?:[^']*)'$/.test(value)) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values[key] = value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => values[name] ?? base[name] ?? "");
  }
  return values;
}

function required(values, key) {
  const value = (values[key] ?? "").trim();
  if (!value) throw new Error(`ui/.env 缺少 ${key}：构建期身份与地址必须显式声明，不能猜默认值`);
  return value;
}

/**
 * 桌面宿主实际需要的那几个构建期字段。
 *
 * 唯一来源是 `ui/.env` 的 `VITE_*`（与浏览器侧 `@zjarlin/config-center` 的 `readBuildConfiguration`
 * 同一批变量）；标题、logo、主题等运营内容不在这里读 —— 它们由内置 SQLite 的
 * `infra_config` 种子经运行期配置接口下发。
 *
 * 历史工作区里可能还留着 `ui/app.config.json`：只在 `.env` 不存在时作为迁移期回退，
 * 不是新增配置的落点。
 */
function readBuildConfiguration(uiDirectory, base = process.env) {
  const envFile = path.join(uiDirectory, ".env");
  if (!fs.existsSync(envFile)) {
    const legacy = path.join(uiDirectory, "app.config.json");
    if (!fs.existsSync(legacy)) {
      throw new Error("ui/.env 不存在：应用前端必须带构建期变量（VITE_APP_ID / VITE_BASE_PATH / VITE_API_BASE）");
    }
    const configuration = JSON.parse(fs.readFileSync(legacy, "utf8"));
    return validate({
      appId: configuration.appId,
      basePath: configuration.basePath ?? "/",
      apiBase: configuration.apiBase,
      dataMode: configuration.dataMode ?? "api",
      title: configuration.title ?? configuration.appId,
    });
  }
  const values = parseEnv(fs.readFileSync(envFile, "utf8"), base);
  return validate({
    appId: required(values, "VITE_APP_ID"),
    basePath: (values.VITE_BASE_PATH || "/").trim(),
    apiBase: required(values, "VITE_API_BASE"),
    dataMode: (values.VITE_DATA_MODE || "api").trim(),
    title: (values.VITE_APP_TITLE || values.VITE_APP_ID).trim(),
  });
}

function validate(configuration) {
  if (!/^[A-Za-z0-9._-]+$/.test(configuration.appId)) {
    throw new Error(`Invalid application id: ${configuration.appId}`);
  }
  if (!configuration.basePath.startsWith("/") || configuration.basePath.startsWith("//")) {
    throw new Error("Desktop requires an absolute UI basePath (for example / or /admin/)");
  }
  if (!/^\/(?!\/)/.test(configuration.apiBase) || configuration.apiBase.includes("?") || configuration.apiBase.includes("#")) {
    throw new Error("Desktop requires a relative API prefix in ui/.env 的 VITE_API_BASE (for example /admin-api)");
  }
  if (!["api", "demo"].includes(configuration.dataMode)) {
    throw new Error(`VITE_DATA_MODE 只能是 api 或 demo：${configuration.dataMode}`);
  }
  return configuration;
}

module.exports = { parseEnv, readBuildConfiguration };
