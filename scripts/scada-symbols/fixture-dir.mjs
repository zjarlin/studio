// 图元夹具目录的**唯一入口**：`studio/migrations/fixtures/scada-symbols`。
//
// 为什么单拆一份：以前 8 个脚本各自拼 `resolve(studioRoot, 'packages/…/catalog/fixtures')`，
// 夹具搬家时改一处漏一处。现在 JSON 不进源码树（几何的事实源在数据库），夹具与它生成的
// 迁移同住在 `migrations/` 下，所有脚本都从这里取路径。
//
// 三个位置的分工：
//   * `fixtures/`（本文件）：迁移生成器的**输入**，冻结夹具 + SVG 源 + 批次清单；
//   * `migrations/{postgres,sqlite}/biz/iot/iot-scada/*.sql`：生成产物，已应用不可回改；
//   * `canvas-kernel/frontend/catalog/symbol-database.mjs`：运行时唯一的**读取**入口
//     （真跑 SQLite 迁移链，让单测与探针拿到的就是库里的那一份）。
import { resolve } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** `studio/` 根。 */
export const STUDIO_ROOT = resolve(here, '../..')

/** 夹具根：成品夹具 `industrial-symbols*.json`、SVG 源 `src/batch<N>/`、批次清单 `plans/`。 */
export const FIXTURE_DIR = resolve(STUDIO_ROOT, 'migrations/fixtures/scada-symbols')

/** 批次清单 `batch<N>-plan.json`（组内顺序 = 资产 id 顺序）。 */
export function planPath(batch) {
  return resolve(FIXTURE_DIR, 'plans', `batch${batch}-plan.json`)
}

/** SVG 源目录 `src/batch<N>/`。 */
export function sourceDir(batch) {
  return resolve(FIXTURE_DIR, 'src', `batch${batch}`)
}

/** 成品夹具 `industrial-symbols.json`（批 1）或 `industrial-symbols-batch<N>.json`。 */
export function fixturePath(batch) {
  return resolve(FIXTURE_DIR, batch === 1 ? 'industrial-symbols.json' : `industrial-symbols-batch${batch}.json`)
}
