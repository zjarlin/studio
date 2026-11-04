import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
// 前端复用统一放在 studio/packages/{biz,system,common}：页面包（pages.ts + src/views），后端 Kotlin 库不再携带 UI。
const PAGE_PACKAGES = [
  { feature: "file", source: "packages/system/system-file", views: ["infra/file", "infra/fileConfig"] },
  { feature: "foundation", source: "packages/system/system-foundation", views: ["infra/config", "system/dict", "system/post"] },
  { feature: "logger", source: "packages/system/system-logger", views: ["infra/apiAccessLog", "infra/apiErrorLog", "system/loginlog", "system/operatelog"] },
  { feature: "user", source: "packages/system/system-user", views: ["system/dept", "system/menu", "system/role", "system/user"] },
  // 低代码元数据管理页面由平台元数据服务页面包拥有，随 CLI 初始化一并下发。
  {
    feature: "lowcode",
    source: "packages/common/metadata-service",
    // sourceFiles 递归复制，列出父目录即可覆盖全部子页。
    views: ["infra/metadata"],
    supportDirectories: ["src/api", "src/components", "src/composables"],
  },
];
const PAGE_COMPONENTS = [
  { feature: "user", source: "packages/system/system-user", file: "src/views/Profile/PersonalCenter.vue" },
];
const API_FILES = [
  "infra/apiAccessLog/index.ts",
  "infra/apiErrorLog/index.ts",
  "infra/config/index.ts",
  "infra/file/index.ts",
  "infra/fileConfig/index.ts",
  "system/dept/index.ts",
  "system/dict/dict.data.ts",
  "system/dict/dict.type.ts",
  "system/loginLog/index.ts",
  "system/menu/index.ts",
  "system/operatelog/index.ts",
  "system/permission/index.ts",
  "system/post/index.ts",
  "system/role/index.ts",
  "system/user/index.ts",
];
// API 客户端以真实应用 ui/src/api 为唯一事实源，模板不再保留第二份静态快照。
const API_SOURCE = "packages/system/system-api/src";

function validateSources() {
  const pageEntries = PAGE_PACKAGES.flatMap(({ source, views }) =>
    views.map((view) => `${source}/src/views/${view}/index.vue`));
  const supportEntries = PAGE_PACKAGES.flatMap(({ source, supportDirectories = [] }) =>
    supportDirectories.map((directory) => `${source}/${directory}/README.md`));
  const requiredFiles = [
    ...pageEntries,
    ...supportEntries,
    ...PAGE_COMPONENTS.map(({ source, file }) => `${source}/${file}`),
    "packages/system/system-foundation/src/views/system/dict/data/index.vue",
    ...API_FILES.map((file) => `${API_SOURCE}/${file}`),
  ];
  const missingFiles = requiredFiles.sort().filter((file) => {
    const source = path.join(SOURCE_ROOT, file);
    return !existsSync(source) || !statSync(source).isFile();
  });
  if (missingFiles.length > 0) {
    throw new Error(`Frontend page package sources are missing from the CLI checkout:\n${missingFiles.join("\n")}`);
  }
}

function sourceFiles(directory) {
  return readdirSync(path.join(SOURCE_ROOT, directory), { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) {
        return sourceFiles(file);
      }
      if (!entry.isFile()) {
        throw new Error(`Frontend page package source must be a regular file: ${file}`);
      }
      return [file];
    });
}

function copyEntries() {
  const pages = PAGE_PACKAGES.flatMap(({ feature, source, views }) => {
    return views.flatMap((view) => sourceFiles(`${source}/src/views/${view}`)
      .map((file) => ({
        source: file,
        target: `src/page-packages/${feature}/${file.slice(source.length + 1)}`,
      })));
  });
  const supports = PAGE_PACKAGES.flatMap(({ feature, source, supportDirectories = [] }) =>
    supportDirectories.flatMap((directory) => sourceFiles(`${source}/${directory}`)
      .map((file) => ({
        source: file,
        target: `src/page-packages/${feature}/${file.slice(source.length + 1)}`,
      }))));
  const apis = API_FILES.map((file) => ({ source: `${API_SOURCE}/${file}`, target: `src/api/${file}` }));
  const components = PAGE_COMPONENTS.map(({ feature, source, file }) => ({
    source: `${source}/${file}`,
    target: `src/page-packages/${feature}/${file}`,
  }));
  return [...pages, ...supports, ...components, ...apis].sort((left, right) => left.target.localeCompare(right.target));
}

// 页面仅从功能包复制；宿主模板不再维护第二份系统页面源码。
// 宿主实际能打开的页面路由：页面包 views 是唯一来源，派生时不再手写第二份清单。
export function shippedViewPrefixes() {
  return [...new Set(PAGE_PACKAGES.flatMap(({ views }) => views))].sort();
}

export function frontendPagePackageFiles(directory) {
  validateSources();
  const files = new Map();
  const entries = copyEntries().map(({ source, target }) => {
    const content = readFileSync(path.join(SOURCE_ROOT, source));
    files.set(path.join(directory, target), content);
    return { source, target, sha256: createHash("sha256").update(content).digest("hex") };
  });
  const manifest = {
    formatVersion: 1,
    packages: PAGE_PACKAGES.map(({ feature, source }) => ({ feature, source })),
    files: entries,
  };
  files.set(path.join(directory, "src/page-packages/manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return files;
}
