// 内聚门禁：把「这个文件该放在哪」从评审手感变成可测量的判据。
//
// 背景：本轮评审里连着五次把「按后缀分目录」误当成「按领域分」。事后能说清对错，
// 事前却没有一个能指着看的数。而「逻辑距离」在代码图上是可以算的：
//
//   * 结构距离 —— 目录树上爬几步（位置，不是关系）；
//   * 耦合距离 —— 图上的最短跳数（它俩在同一条链路上吗）；
//   * LCOM4    —— 一个目录里的文件分成几个互不相干的连通分量（几件事）。
//
// 这两把尺子合起来才能判「该不该在一起」：
//
//   A. `generic-directory`（目录级）：名字是**通用后缀**（`utils/` `hooks/` `helpers/`…）
//      且内部 LCOM4 > 1。这类名字不描述领域，成员只能靠「碰巧被用到」聚合 ——
//      一旦连通分量 > 1，就说明它同时装着几件互不相干的事。`hooks/`（`useForm` 表单域
//      + `useCache` 存储端口）正是这条命中的形态。
//   B. `outsider-file`（文件级）：落在通用后缀目录里的某个文件，协作对象却有 >= 2/3
//      在另一个目录、且同目录里没人理它。这是「整个目录已经拆好了，但漏了一个文件」，
//      报出来给的是「把这个文件搬到那里」，可直接执行。
//
// 两条都**只查通用后缀目录**，这是有意的。第一版对全仓每个文件都算「协作对象在别处」，
// 报了 94 条几乎全是误报：`backend/remote.ts` 引用 `shared/index.ts`、页面引用同包
// `connection/`，都是 AGENTS.md 规定的分层与页面结构。判据必须能从「正常分层」里
// 挑出「放错了」，否则它只会被调宽阈值。
//
// 包级的稳定性（Martin 的不稳定性 I = Ce / (Ca + Ce)）用 `--report` 看，不作门禁：
// 它描述的是**方向**（依赖应指向更稳定的一侧），而本仓的包依赖方向已由
// `feature-package-check` 的成环检查守着，再报一遍只会让两处结论打架。
//
// 门禁只报**可操作**的问题：每条都给出「谁和谁该在一起」，而不是一个不解释的数。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

import { buildGraph, defaultRoots } from './graph.mjs'
import {
  directoryCohesion,
  graphDistance,
  instability,
  internalCohesion,
  packageCoupling,
  structuralDistance
} from './metrics.mjs'
import { DEFAULT_RULES, applyRules } from './rules.mjs'
import { hostRootFrom, studioRel } from '../lib/packages.mjs'

/**
 * @param {string} appRoot
 * @param {{ roots?: string[], rules?: object }} [options]
 */
export function checkCohesion(appRoot, options = {}) {
  const graph = buildGraph(appRoot, { roots: options.roots ?? defaultRoots(appRoot) })
  const rules = { ...DEFAULT_RULES, ...(options.rules ?? {}) }
  const problems = applyRules(graph, rules, { directoryCohesion, graphDistance, structuralDistance })
  return { graph, problems, rules }
}

export { directoryCohesion, graphDistance, internalCohesion, instability, packageCoupling, structuralDistance }
export { buildGraph } from './graph.mjs'

const here = dirname(fileURLToPath(import.meta.url))
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // 位置参数是仓库根；`--json` / `--report` 是开关，不能当成路径吃掉。
  const positional = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  const appRoot = resolve(positional[0] ?? hostRootFrom(import.meta.url))
  const json = process.argv.includes('--json')
  const report = process.argv.includes('--report')
  if (!existsSync(join(appRoot, studioRel(appRoot, 'packages')))) {
    console.error(`[cohesion-check] 不是应用仓库根（缺少 studio/packages 或 packages）：${appRoot}`)
    process.exit(2)
  }
  const { graph, problems } = checkCohesion(appRoot)

  if (report) {
    const rows = packageCoupling(graph)
    const worst = rows
      .map((row) => ({
        ...row,
        i: instability(row.fanIn, row.fanOut)
      }))
      .sort((a, b) => (b.fanIn ?? 0) - (a.fanIn ?? 0))
      .slice(0, 25)
    console.log(`[cohesion-check] 图：${graph.nodes.size} 个节点，${graph.edges.length} 条边`)
    console.log('包'.padEnd(56) + '扇入  扇出  不稳定 I')
    for (const row of worst) {
      console.log(
        row.unit.replace(appRoot + '/', '').padEnd(56) +
          String(row.fanIn).padStart(4) +
          String(row.fanOut).padStart(6) +
          String(row.i === null ? '-' : row.i.toFixed(2)).padStart(10)
      )
    }
  }

  if (json) {
    console.log(JSON.stringify({ problems }, null, 2))
  } else if (problems.length) {
    console.error(`[cohesion-check] 不合格 ${problems.length} 项：`)
    for (const p of problems) {
      console.error(`\n  ${p.file}`)
      if (p.line) console.error(`    ${p.line}  [${p.rule}] ${p.message}`)
      else console.error(`    [${p.rule}] ${p.message}`)
      for (const detail of p.details ?? []) console.error(`      · ${detail}`)
    }
  } else {
    console.log('[cohesion-check] 通过：没有「通用后缀目录装多件事」，也没有「协作对象全在别处的落单文件」。')
  }
  process.exit(problems.length ? 1 : 0)
}
