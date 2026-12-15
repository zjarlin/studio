#!/usr/bin/env node
// 页面组合门禁入口：C1 / C1b / C2–C9。
//
// 用法（应用仓库根或 studio 单独检出）：
//   node studio/scripts/composition-check/cli.mjs [appRoot] [--json] [--update-baseline]
//
// 只读，除非显式 `--update-baseline`（把当前全部违规写进例外台账，仅用于批次登记）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  checkGeneratorRules,
  checkStaticRules,
  walkSources,
} from "./rules.mjs";
import {
  BASELINE_FILE,
  defaultException,
  readBaseline,
  splitByBaseline,
  validateExceptions,
} from "./baseline.mjs";

const here = dirname(fileURLToPath(import.meta.url));

function findRoot(start) {
  let dir = start;
  let studioRoot = null;
  for (let i = 0; i < 6; i += 1) {
    if (
      existsSync(join(dir, "studio/packages")) &&
      existsSync(join(dir, "studio/package.json"))
    ) {
      return {
        root: dir,
        packages: join(dir, "studio/packages"),
        dir: "studio/scripts/composition-check",
      };
    }
    if (
      existsSync(join(dir, "packages")) &&
      existsSync(join(dir, "package.json"))
    ) {
      studioRoot ??= {
        root: dir,
        packages: join(dir, "packages"),
        dir: "scripts/composition-check",
      };
    }
    dir = dirname(dir);
  }
  if (studioRoot) return studioRoot;
  throw new Error(`找不到 studio/packages 或 packages（从 ${start} 上溯）`);
}

async function loadGenerator(root) {
  const config = join(root, "ui/uno.config.ts");
  if (!existsSync(config)) return null;
  try {
    const { createJiti } = await import("jiti");
    const { createGenerator } = await import("unocss");
    const jiti = createJiti(import.meta.url);
    const userConfig = await jiti.import(pathToFileURL(config).href, {
      default: true,
    });
    const generator = await createGenerator(userConfig);
    return async (token) => {
      const { css } = await generator.generate(token, { preflights: false });
      return css;
    };
  } catch (error) {
    console.error(
      `[composition] 无法加载 ui/uno.config.ts，C9 生成器断言跳过：${error.message}`,
    );
    return null;
  }
}

const { root, packages, dir } = findRoot(here);
const json = process.argv.includes("--json");
const updateBaseline = process.argv.includes("--update-baseline");

const sources = walkSources(packages);
const staticResult = checkStaticRules({
  root,
  sources,
  extraDirs: [join(root, "ui/src")],
});
const generate = await loadGenerator(root);
const generatedFindings = generate
  ? await checkGeneratorRules({
      root,
      utilityCandidates: staticResult.utilityCandidates,
      alphaCandidates: staticResult.alphaCandidates,
      generate,
    })
  : [];

const dedupe = new Map();
for (const item of [...staticResult.findings, ...generatedFindings]) {
  const key = `${item.rule}\u0000${item.file}\u0000${item.symbol ?? ""}`;
  if (!dedupe.has(key)) dedupe.set(key, item);
}
const findings = [...dedupe.values()];

const baseline = readBaseline(root, dir);
const baselineProblems = validateExceptions(baseline.exceptions);
if (baselineProblems.length) {
  console.error(`[composition] 例外台账损坏 ${baselineProblems.length} 条：`);
  for (const problem of baselineProblems)
    console.error(`  - ${baseline.file} ${problem}`);
  process.exit(2);
}

if (updateBaseline) {
  const exceptions = findings
    .map(defaultException)
    .sort((a, b) =>
      `${a.file}${a.rule}${a.symbol ?? ""}`.localeCompare(
        `${b.file}${b.rule}${b.symbol ?? ""}`,
      ),
    );
  writeFileSync(
    join(root, dir, BASELINE_FILE),
    `${JSON.stringify({ exceptions }, null, 2)}\n`,
  );
  console.log(
    `[composition] 已登记 ${exceptions.length} 条例外到 ${dir}/${BASELINE_FILE}`,
  );
  process.exit(0);
}

const { violations, stale } = splitByBaseline(findings, baseline.exceptions);
const summary = {};
for (const item of findings) summary[item.rule] = (summary[item.rule] ?? 0) + 1;

if (json) {
  console.log(
    JSON.stringify(
      { total: findings.length, summary, violations, stale },
      null,
      2,
    ),
  );
  process.exit(violations.length || stale.length ? 1 : 0);
}

if (stale.length) {
  console.error(
    `[composition] 例外台账有 ${stale.length} 条已失效（对应代码已合规或已删除），请删除：`,
  );
  for (const item of stale)
    console.error(`  - ${item.rule} ${item.file} ${item.symbol ?? ""}`);
}

if (violations.length) {
  console.error(
    `[composition] 不合格 ${violations.length} 项（共检出 ${findings.length} 项）：`,
  );
  let currentFile = "";
  for (const item of violations) {
    if (item.file !== currentFile) {
      currentFile = item.file;
      console.error(`\n  ${item.file}`);
    }
    console.error(`    ${item.line ?? "-"}  [${item.rule}] ${item.message}`);
  }
}

if (violations.length || stale.length) process.exit(1);

const counts = Object.entries(summary)
  .map(([rule, count]) => `${rule}=${count}`)
  .join(" ");
console.log(
  `[composition] 通过：${findings.length} 项存量违规均在台账内（${counts || "无"}）；` +
    `例外 ${baseline.exceptions.length} 条。`,
);
