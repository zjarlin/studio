import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PAGE_PACKAGES = [
  { feature: "file", source: "lib/system/file/ui", views: ["infra/file", "infra/fileConfig"] },
  { feature: "foundation", source: "lib/system/foundation/ui", views: ["infra/config", "system/dict", "system/post"] },
  { feature: "logger", source: "lib/system/logger/ui", views: ["infra/apiAccessLog", "infra/apiErrorLog", "system/loginlog", "system/operatelog"] },
  { feature: "user", source: "lib/system/user/ui", views: ["system/dept", "system/menu", "system/role", "system/user"] },
  // 低代码元数据管理页面由平台元数据服务模块拥有，随 CLI 初始化一并下发。
  {
    feature: "lowcode",
    source: "lib/metadata/impl-metadata-service/ui",
    // sourceFiles 递归复制，列出父目录即可覆盖全部子页。
    views: ["infra/metadata"],
    supportDirectories: ["src/api", "src/components", "src/composables"],
  },
];
const PAGE_COMPONENTS = [
  { feature: "user", source: "lib/system/user/ui", file: "src/views/Profile/PersonalCenter.vue" },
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
const API_SOURCE = "apps/iot-app/ui/src/api";

function validateSources() {
  const pageEntries = PAGE_PACKAGES.flatMap(({ source, views }) =>
    views.map((view) => `${source}/src/views/${view}/index.vue`));
  const supportEntries = PAGE_PACKAGES.flatMap(({ source, supportDirectories = [] }) =>
    supportDirectories.map((directory) => `${source}/${directory}/README.md`));
  const requiredFiles = [
    ...pageEntries,
    ...supportEntries,
    ...PAGE_COMPONENTS.map(({ source, file }) => `${source}/${file}`),
    "lib/system/foundation/ui/src/views/system/dict/data/index.vue",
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
