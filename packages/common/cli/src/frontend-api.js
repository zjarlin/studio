import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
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

// 仅同步宿主 API 适配契约；页面通过依赖引用原包，禁止复制。
export function frontendApiFiles(directory) {
  const files = new Map();
  const entries = API_FILES.map((file) => {
    const source = `packages/system/system-api/src/${file}`;
    const target = `src/api/${file}`;
    const content = readFileSync(path.join(SOURCE_ROOT, source));
    files.set(path.join(directory, target), content);
    return { source, target, sha256: createHash("sha256").update(content).digest("hex") };
  });
  files.set(path.join(directory, "src/api/provenance.json"), `${JSON.stringify({ formatVersion: 1, files: entries }, null, 2)}\n`);
  return files;
}
