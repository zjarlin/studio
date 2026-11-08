import { createHash } from "node:crypto";
import path from "node:path";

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

// 宿主 API 只做转发：实现放在 @zjarlin/system-api（studio 子模块），
// 生成的应用不再复制一份源码，改一次所有应用同时生效。
const PROVENANCE_VERSION = 2;

function reExportSpecifier(file) {
  return `@zjarlin/system-api/${file.replace(/\.ts$/, "")}`;
}

function reExportSource(file) {
  const specifier = reExportSpecifier(file);
  return `// 由 ${specifier} 提供唯一实现；本文件只是宿主别名，不再复制源码。\n` +
    `export * from '${specifier}'\n`;
}

export function frontendApiFiles(directory) {
  const files = new Map();
  const entries = API_FILES.map((file) => {
    const source = `packages/system/system-api/src/${file}`;
    const target = `src/api/${file}`;
    const content = Buffer.from(reExportSource(file), "utf8");
    files.set(path.join(directory, target), content);
    return {
      source,
      target,
      specifier: reExportSpecifier(file),
      sha256: createHash("sha256").update(content).digest("hex"),
    };
  });
  files.set(
    path.join(directory, "src/api/provenance.json"),
    `${JSON.stringify({ formatVersion: PROVENANCE_VERSION, files: entries }, null, 2)}\n`,
  );
  return files;
}
