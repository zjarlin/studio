import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
// 契约是本包自带的 `./login.js`：CLI 作为独立 npm 发布物，不能依赖 studio 里的兄弟包
// （`@zjarlin/config-center` 未发布，且 bin 启动器的安装目录旁根本没有它）。
// 两边一致性由 test/login-contract.test.js 钉住。
import { validateLoginConfiguration } from "./login.js";

export const LOGIN_OPTIONS = ["login-config", "login-layout", "login-background", "login-background-color", "login-hero-image", "login-title"];
const IMAGE_FIELDS = { backgroundImage: "login-background", heroImage: "login-hero" };
const OPTION_FIELDS = {
  "login-layout": "layout",
  "login-background": "backgroundImage",
  "login-background-color": "backgroundColor",
  "login-hero-image": "heroImage",
  "login-title": "formTitle",
};

function resolveInputImage(value, directory) {
  if (!value || /^(https?:\/\/|data:image\/)/i.test(value)) {
    return value;
  }
  return path.resolve(directory, value);
}

export function resolveLoginDefaults(existing, values, cwd) {
  let login = validateLoginConfiguration(existing ?? {});
  if (values["login-config"] !== undefined) {
    const file = path.resolve(cwd, values["login-config"]);
    const input = JSON.parse(readFileSync(file, "utf8"));
    validateLoginConfiguration(input);
    for (const field of Object.keys(IMAGE_FIELDS)) {
      if (input[field]) {
        input[field] = resolveInputImage(input[field], path.dirname(file));
      }
    }
    login = { ...login, ...input };
  }
  for (const [option, field] of Object.entries(OPTION_FIELDS)) {
    if (values[option] !== undefined) {
      login[field] = Object.hasOwn(IMAGE_FIELDS, field)
        ? resolveInputImage(values[option], cwd)
        : values[option];
    }
  }
  if (values["login-background"] !== undefined) {
    login.backgroundType = "image";
  }
  return validateLoginConfiguration(login);
}

// 将本机图片和设置面板导出的图片收归工作区，保证后续 add app 可重复生成。
export function resolveLoginAssets(config, root) {
  if (config.template === "none") {
    return [];
  }
  const assets = [];
  for (const [field, name] of Object.entries(IMAGE_FIELDS)) {
    const value = config.defaults.login?.[field];
    if (!value || /^https?:\/\//i.test(value)) {
      continue;
    }
    let content;
    let extension;
    if (value.startsWith("data:")) {
      const [, format, encoded] = /^data:image\/([^;]+);base64,(.+)$/i.exec(value);
      extension = { "svg+xml": ".svg", "x-icon": ".ico", "vnd.microsoft.icon": ".ico" }[format.toLowerCase()] ?? `.${format.toLowerCase()}`;
      content = Buffer.from(encoded, "base64");
    } else {
      const file = path.resolve(root, value);
      if (!existsSync(file) || !statSync(file).isFile()) {
        throw new Error(`login ${field} file does not exist: ${value}`);
      }
      extension = path.extname(file).toLowerCase();
      if (statSync(file).size > 5 * 1024 * 1024) {
        throw new Error(`login ${field} image must be at most 5 MB`);
      }
      content = readFileSync(file);
    }
    if (![".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"].includes(extension)) {
      throw new Error(`login ${field} image must be SVG, PNG, JPEG, WebP or ICO`);
    }
    if (!content.length || content.length > 5 * 1024 * 1024) {
      throw new Error(`login ${field} image must be non-empty and at most 5 MB`);
    }
    assets.push({ field, fileName: `${name}${extension}`, content });
  }
  return assets;
}
