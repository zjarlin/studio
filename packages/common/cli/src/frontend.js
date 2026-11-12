import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LOGIN_OPTIONS, resolveLoginDefaults } from "./frontend-login.js";
import { validateLoginConfiguration } from "../templates/admin-shell/src/features/login/config.mjs";

export const FRONTEND_FILE = ".code-studio/frontend.json";
export const FRONTEND_OPTIONS = ["frontend", "app-title", "app-logo", "theme-color", "ui-base", "api-base", ...LOGIN_OPTIONS];
const TEMPLATE_DIRECTORY = fileURLToPath(new URL("../templates/admin-shell/", import.meta.url));
const DEFAULTS = {
  themeColor: "#409eff",
  locale: "zh-CN",
  basePath: "/",
  apiBase: "/admin-api",
  dataMode: "api",
  showTagsView: true,
  showFooter: false,
  footer: "管理后台",
  // 生成的管理后台默认带线上排查入口：只有超级管理员可见；运行期由后端 `ui.devtools` 下发，可随时关闭。
  devtools: { enabled: true, roles: ["super_admin"] },
};
const OPTION_FIELDS = {
  "app-title": "title",
  "app-logo": "logo",
  "theme-color": "themeColor",
  "ui-base": "basePath",
  "api-base": "apiBase",
};

function assertText(value, name) {
  if (typeof value !== "string" || !value.trim() || /[\x00-\x1f]/.test(value)) {
    throw new Error(`${name} must be non-empty text without control characters`);
  }
}

function assertWebPath(value, name, allowRemote = false) {
  assertText(value, name);
  if (value.startsWith("/") && !value.startsWith("//") && !/[\\?#]/.test(value)) {
    return;
  }
  if (allowRemote) {
    const url = URL.canParse(value) ? new URL(value) : undefined;
    if (url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      return;
    }
  }
  throw new Error(`${name} must be an absolute URL path${allowRemote ? " or an HTTP(S) URL" : ""}`);
}

function validateConfig(config) {
  if (config.formatVersion !== 1 || !["yudao", "none"].includes(config.template)) {
    throw new Error("frontend configuration requires formatVersion 1 and template yudao or none");
  }
  if (!config.defaults || typeof config.defaults !== "object" || Array.isArray(config.defaults)) {
    throw new Error("frontend defaults must be an object");
  }
  const defaults = config.defaults;
  const supported = new Set([...Object.keys(DEFAULTS), "title", "logo", "login"]);
  if (Object.keys(defaults).some((key) => !supported.has(key))) {
    throw new Error("frontend defaults contain unsupported fields");
  }
  if (defaults.login !== undefined) {
    validateLoginConfiguration(defaults.login);
  }
  if (defaults.title !== undefined) {
    assertText(defaults.title, "app-title");
  }
  if (defaults.logo !== undefined) {
    assertText(defaults.logo, "app-logo");
  }
  if (!/^#[0-9a-f]{6}$/i.test(defaults.themeColor)) {
    throw new Error("theme-color must be a six-digit hex color, such as #409eff");
  }
  assertWebPath(defaults.basePath, "ui-base");
  assertWebPath(defaults.apiBase, "api-base", true);
  if (defaults.dataMode !== undefined && !["demo", "api"].includes(defaults.dataMode)) {
    throw new Error("frontend dataMode must be demo or api");
  }
  assertText(defaults.footer, "footer");
  if (defaults.locale !== "zh-CN" || typeof defaults.showTagsView !== "boolean" || typeof defaults.showFooter !== "boolean") {
    throw new Error("frontend locale must be zh-CN; showTagsView and showFooter must be booleans");
  }
  if (defaults.devtools !== undefined) {
    const devtools = defaults.devtools;
    if (!devtools || typeof devtools !== "object" || Array.isArray(devtools)) {
      throw new Error("frontend devtools must be an object");
    }
    if (typeof devtools.enabled !== "boolean") {
      throw new Error("frontend devtools.enabled must be a boolean");
    }
    if (!Array.isArray(devtools.roles) || devtools.roles.length === 0 || devtools.roles.some((role) => typeof role !== "string" || !role.trim())) {
      throw new Error("frontend devtools.roles must be a non-empty array of non-empty strings");
    }
  }
  return config;
}

// 默认值里的对象必须逐应用复制：共享同一份 devtools 会让后续修改串到别的应用。
function cloneDevtools(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  return { ...value, roles: Array.isArray(value.roles) ? [...value.roles] : value.roles };
}

export function resolveFrontendConfig(root, values = {}, cwd = root) {
  const file = path.join(root, FRONTEND_FILE);
  const existing = existsSync(file) ? validateConfig(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const defaults = { ...DEFAULTS, ...existing?.defaults };
  defaults.devtools = cloneDevtools(defaults.devtools);
  defaults.login = resolveLoginDefaults(defaults.login, values, cwd);
  for (const [option, field] of Object.entries(OPTION_FIELDS)) {
    if (values[option] !== undefined) {
      defaults[field] = values[option];
    }
  }
  return validateConfig({ formatVersion: 1, template: values.frontend ?? existing?.template ?? "yudao", defaults });
}

/** 运行期配置种子迁移：PostgreSQL 与 SQLite 各一份，桌面端不连管理库时必须能本地初始化。 */
export const RUNTIME_CONFIGURATION_MIGRATION =
  "src/main/resources/db/migration/V20261112_200000__runtime_configuration_seed.sql";
export const SQLITE_RUNTIME_CONFIGURATION_MIGRATION =
  "src/main/resources/db/migration-sqlite/V20261112_200000__runtime_configuration_seed.sql";

// 运行期配置的 id 段固定，避免与系统内置的 1-13 号参数撞号；重复执行由 ON CONFLICT 兜住。
const RUNTIME_CONFIGURATION_ID_BASE = 9000000000100;
const RUNTIME_CONFIGURATION_KEYS = [
  ["title", "应用标题", "应用标题；留空则回落到构建期 VITE_APP_TITLE"],
  ["logo", "应用标志", "相对路径跟随部署前缀，也可写绝对地址"],
  ["themeColor", "主题色", "六位十六进制；写错时前端回落默认值"],
  ["locale", "界面语言", ""],
  ["showTagsView", "显示页签", ""],
  ["showFooter", "显示页脚", ""],
  ["footer", "页脚文字", ""],
  ["login", "登录页展示", "JSON；字段由前端 normalizeLoginConfiguration 校验"],
  ["devtools", "线上排障入口", "JSON；roles 决定谁能看到线上排查入口"],
];

function envValue(value) {
  const text = String(value);
  // dotenv 只在双引号内解析转义；无特殊字符时不加引号，便于人工编辑。
  return /^[A-Za-z0-9_./:@-]+$/.test(text) ? text : `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * 构建期变量：只有「浏览器发出任何请求之前就必须确定」的值才写进 `.env`。
 *
 * `appId` / `basePath` / `apiBase` / `dataMode` 决定存储命名空间、产物资源路径与请求基址，
 * 编译时就被内联；`VITE_APP_TITLE` 只在配置接口不可用时兜底。
 * 品牌文案、主题、登录页与开关一律不进产物，改完不必重新发版 —— 见下面的运行期种子。
 */
export function renderBuildEnvironment(appId, config) {
  const defaults = config.defaults;
  return [
    "# ── 构建期变量 ─────────────────────────────────────────────────────────────────",
    "# 判据是「浏览器发出任何请求之前就必须确定，或者决定产物结构」。这些值在 `vite build`",
    "# 时被写进 HTML/JS，运行期改不了；改完必须重新构建。",
    "#",
    "# 其余（标题、logo、主题色、locale、页签/页脚、登录页、DevTools 门控）由后端",
    "# `GET <apiBase>/system/app-config` 下发，种子值见同目录的 V20261112_200000 迁移。",
    "#   VITE_APP_ID        应用标识，同时是 localStorage 命名空间；改它等于换一个「应用」",
    "#   VITE_BASE_PATH     部署前缀，等于 vite.config.ts 的 base，写进产物里的资源 URL",
    "#   VITE_DATA_MODE     api | demo：部署事实，决定请求走真实后端还是本地演示数据",
    "#   VITE_APP_TITLE     可选，仅在配置接口不可用时给标题兜底",
    `VITE_APP_ID=${envValue(appId)}`,
    `VITE_BASE_PATH=${envValue(defaults.basePath)}`,
    `VITE_DATA_MODE=${envValue(defaults.dataMode ?? "api")}`,
    `VITE_APP_TITLE=${envValue(defaults.title ?? appId)}`,
    "",
    "# 管理 API 基地址。写成绝对地址时浏览器直连后端（Network 里能看到真实域名）；",
    "# 写成 /admin-api 时走 Vite/宿主反向代理。运行期配置也从这里拼出来，所以它是构建期变量。",
    `VITE_API_BASE=${envValue(defaults.apiBase)}`,
    "",
  ].join("\n");
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

/**
 * 运行期配置种子（写入管理库的 `infra_config`，`category='ui'`）。
 *
 * 为什么在 SQL 里而不是前端文件里：标题、logo、主题色、登录页、页脚、DevTools 门控
 * 都是「发版之后还会改」的内容。放在产物里改一次文案就要重新构建发版；放在配置表里，
 * 改完等一个缓存窗口（默认 60 秒）就生效。
 *
 * 值的编码规则与后端 provider 对齐：`true`/`false`/`null` 是字面量，以 `{` 或 `[` 开头
 * 按 JSON 解析，其余原样当字符串 —— 所以标题不会被误解析成数字。
 */
export function renderRuntimeConfigurationSeed(appId, config, { sqlite = false, logo, login } = {}) {
  const defaults = config.defaults;
  const values = {
    title: defaults.title ?? appId,
    // logo 允许被自定义图标覆盖（文件被复制进 public/），所以取解析后的值。
    logo: logo ?? defaults.logo ?? "/logo.svg",
    themeColor: defaults.themeColor,
    locale: defaults.locale,
    showTagsView: String(defaults.showTagsView),
    showFooter: String(defaults.showFooter),
    footer: defaults.footer,
    login: JSON.stringify(validateLoginConfiguration(login ?? defaults.login ?? {})),
    devtools: JSON.stringify(cloneDevtools(defaults.devtools) ?? { enabled: true, roles: ["super_admin"] }),
  };
  const rows = RUNTIME_CONFIGURATION_KEYS.map(([key, name, remark], index) => {
    const id = RUNTIME_CONFIGURATION_ID_BASE + index;
    const visible = sqlite ? 1 : "TRUE";
    return `    (${id}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1, 'ui', ${sqlText(key)}, ${sqlText(name)}, 2, ${visible}, ${sqlText(values[key])}, ${sqlText(remark)})`;
  });
  const conflict = sqlite ? "ON CONFLICT DO NOTHING;" : 'ON CONFLICT ("config_key") DO NOTHING;';
  const dialectNote = sqlite
    ? "-- SQLite 版本：桌面端不连管理库，运行期配置必须随包内置，否则首帧只剩构建期变量（标题空白）。"
    : "-- PostgreSQL 版本：管理端运行期配置的管理库落点。";
  return `-- 运行期应用配置的默认值（${appId}）。
--
${dialectNote}
--
-- 消费方是 @zjarlin/config-center（前端）与 impl-config-center-ktor（后端：
-- GET <apiPrefix>/system/app-config，响应是裸 JSON 对象）。键集合由前端白名单决定，
-- 这里多写不会生效；category 固定 ui，config_key 直接用前端的字段名。
--
-- 值的编码规则（后端 provider 按这个解码）：true/false/null 是字面量，
-- 以 { 或 [ 开头按 JSON 解析，其余原样当字符串。
--
-- ${sqlite ? "ON CONFLICT DO NOTHING" : 'ON CONFLICT ("config_key") DO NOTHING'}：重复执行安全，已有的人工修改不会被覆盖。
INSERT INTO ${sqlite ? "infra_config" : '"infra_config"'} (
    ${sqlite ? "id, create_time, update_time, creator, updater," : '"id", "create_time", "update_time", "creator", "updater",'}
    ${sqlite ? "category, config_key, name, type, visible, value, remark" : '"category", "config_key", "name", "type", "visible", "value", "remark"'}
) VALUES
${rows.join(",\n")}
${conflict}
`;
}

export function renderFrontendConfig(config) {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function templateFiles(directory = TEMPLATE_DIRECTORY) {
  return readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name)).flatMap((entry) => {
    if (["node_modules", "dist", ".git"].includes(entry.name)) {
      return [];
    }
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? templateFiles(file) : [file];
  });
}

// 自定义图标随宿主保存；后续创建应用不再依赖最初的文件路径。
export function resolveFrontendLogo(config, cwd) {
  const value = config.defaults.logo;
  if (!value) {
    return undefined;
  }
  const localFile = path.resolve(cwd, value);
  if (existsSync(localFile)) {
    const extension = path.extname(localFile).toLowerCase();
    if (![".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"].includes(extension)) {
      throw new Error("app-logo file must be SVG, PNG, JPEG, WebP or ICO");
    }
    return { fileName: `app-logo${extension}`, content: readFileSync(localFile) };
  }
  assertWebPath(value, "app-logo", true);
  return undefined;
}

/**
 * 生成前端宿主文件。`uiRoot` 是前端目录的父目录（legacy 布局是 apps/<app>，flat 布局是仓库根），
 * `workspaceRoot` 用于计算页面包依赖的相对路径。
 *
 * 产物里**没有** `app.config.json`：构建期事实写进 `ui/.env`（`VITE_*`），
 * 运营内容写进后端 `infra_config` 的种子迁移。这两份合起来才是原来的那份配置。
 */
export function frontendFiles(uiRoot, appId, config, logo, loginAssets = [], workspaceRoot = uiRoot) {
  if (config.template === "none") {
    return new Map();
  }
  const directory = path.join(uiRoot, "ui");
  // 应用模块目录：legacy 是 apps/<app>，flat 固定是仓库根的 backend。
  const moduleDirectory = path.dirname(directory) === workspaceRoot
    ? path.join(workspaceRoot, "backend")
    : path.dirname(directory);
  // 页面与 REST 契约都来自显式依赖（studio/packages/**），模板不再复制转发层。
  const files = new Map(templateFiles().map((file) => [path.join(directory, path.relative(TEMPLATE_DIRECTORY, file)), readFileSync(file)]));
  const packageFile = path.join(directory, "package.json");
  const manifest = JSON.parse(files.get(packageFile).toString("utf8"));
  const studioPath = path.relative(directory, path.join(workspaceRoot, "studio")).split(path.sep).join("/");
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    if (version.startsWith("file:../studio/")) manifest.dependencies[name] = version.replace("file:../studio/", `file:${studioPath}/`);
  }
  manifest.name = `${appId}-ui`;
  manifest.scripts["prepare:page-catalog"] = manifest.scripts["prepare:page-catalog"].replace("../studio", studioPath);
  files.set(packageFile, `${JSON.stringify(manifest, null, 2)}\n`);
  // vite.config.ts 不走 resolve.alias，studio 源码只能相对引用：模板按 flat 布局写成
  // `../studio/...`，legacy 是 `apps/<app>/ui`，原样照抄会指到 `apps/<app>/studio` 不存在。
  // 这里按实际布局把前缀改写成真正的相对路径 —— 生成物必须在两种布局下都能被 Vite 加载。
  const viteFile = path.join(directory, "vite.config.ts");
  const viteSource = files.get(viteFile)?.toString("utf8");
  if (viteSource) {
    files.set(viteFile, Buffer.from(viteSource.replaceAll("../studio/packages", `${studioPath}/packages`), "utf8"));
  }
  const appConfig = {
    formatVersion: 1,
    template: "yudao",
    appId,
    title: config.defaults.title ?? appId,
    logo: logo ? `/${logo.fileName}` : config.defaults.logo ?? "/logo.svg",
    ...config.defaults,
    login: validateLoginConfiguration(config.defaults.login ?? {}),
  };
  for (const asset of loginAssets) {
    appConfig.login[asset.field] = `/${asset.fileName}`;
    files.set(path.join(directory, "public", asset.fileName), asset.content);
  }
  if (logo) {
    appConfig.logo = `/${logo.fileName}`;
    files.set(path.join(directory, "public", logo.fileName), logo.content);
  }
  files.set(path.join(directory, ".env"), renderBuildEnvironment(appId, config));
  // 运行期配置的默认值：管理库（PG）与桌面端内置库（SQLite）各一份，值完全同源。
  const seed = { logo: appConfig.logo, login: appConfig.login };
  files.set(
    path.join(moduleDirectory, RUNTIME_CONFIGURATION_MIGRATION),
    renderRuntimeConfigurationSeed(appId, config, seed),
  );
  files.set(
    path.join(moduleDirectory, SQLITE_RUNTIME_CONFIGURATION_MIGRATION),
    renderRuntimeConfigurationSeed(appId, config, { ...seed, sqlite: true }),
  );
  // index.html 的 <title> 保留 `%VITE_APP_TITLE%` 占位，不在生成时写死文案：
  // 同一个标题已经进了 `.env` 与运行期种子，再往 HTML 里写一份就是第三个副本，
  // 改品牌必漂。构建时 Vite 用 `.env` 的值填进去；`vite.config.ts` 的
  // `indexTitlePlaceholder()` 负责在变量为空时清掉残留占位。
  return files;
}
