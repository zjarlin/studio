#!/usr/bin/env node
// 死代码门禁入口。
//
// 用法（在应用仓库根或 studio 根）：
//   node studio/scripts/dead-code-check/cli.mjs [appRoot]
//
// 只读，不写任何文件；非 0 即中断构建。
//
// 退出码：0 全部可达；1 有死代码或仓内说明符解析不到；2 环境不成立（跑错仓库形状）。
// `2` 与 `1` 必须分开：把「这里根本没法判定」报成「查出 80 个死文件」，下一个人就会
// 照着报告删真代码 —— 那是这个门禁最贵的失败方式。
import { resolve } from 'node:path'

import { checkDeadCode, formatProblems } from './index.mjs'
import { hostRootFrom } from '../lib/packages.mjs'

const appRoot = resolve(process.argv[2] ?? hostRootFrom(import.meta.url))

let result
try {
  result = checkDeadCode(appRoot)
} catch (error) {
  // 环境不成立（studio 单独检出、扫描根为空）与「查出了问题」是两件事，不能混成一个退出码。
  console.error(`[dead-code] 无法判定：${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

const text = formatProblems(result)
if (text) {
  console.error(`[dead-code] 不合格：\n${text}`)
  process.exit(1)
}
console.log(`[dead-code] 通过：${result.nodes} 个源码文件全部可达（${result.entrySeeds.length} 个结构化入口）。`)
