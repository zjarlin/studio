import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { frontendApiFiles } from "./frontend-api.js";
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
  // 生成的管理后台默认带线上排查入口：只有超级管理员可见，可在 app.config.json 关闭。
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

export function renderFrontendConfig(config) {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
 */
export function frontendFiles(uiRoot, appId, config, logo, loginAssets = [], workspaceRoot = uiRoot) {
  if (config.template === "none") {
    return new Map();
  }
  const directory = path.join(uiRoot, "ui");
  const pageFiles = frontendApiFiles(directory);
  const files = new Map(templateFiles().map((file) => [path.join(directory, path.relative(TEMPLATE_DIRECTORY, file)), readFileSync(file)]));
  for (const [file, content] of pageFiles) {
    files.set(file, content);
  }
  const packageFile = path.join(directory, "package.json");
  const manifest = JSON.parse(files.get(packageFile).toString("utf8"));
  const studioPath = path.relative(directory, path.join(workspaceRoot, "studio")).split(path.sep).join("/");
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    if (version.startsWith("file:../studio/")) manifest.dependencies[name] = version.replace("file:../studio/", `file:${studioPath}/`);
  }
  manifest.name = `${appId}-ui`;
  manifest.scripts["prepare:page-catalog"] = manifest.scripts["prepare:page-catalog"].replace("../studio", studioPath);
  files.set(packageFile, `${JSON.stringify(manifest, null, 2)}\n`);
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
  files.set(path.join(directory, "app.config.json"), renderFrontendConfig(appConfig));
  // 模板 index.html 的 <title> 是空的：静态首帧（JS 未执行）也不会出现无名标签页。
  const indexFile = path.join(directory, "index.html");
  const indexSource = files.get(indexFile);
  if (indexSource) {
    files.set(indexFile, Buffer.from(
      indexSource.toString("utf8").replace("<title></title>", `<title>${escapeHtml(appConfig.title)}</title>`),
      "utf8",
    ));
  }
  return files;
}
