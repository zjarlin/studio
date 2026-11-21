// 例外台账。
//
// 例外不是关掉规则，而是把「这一处暂时不合规、为什么、什么时候该消失」写进仓库，
// 让门禁只对新增违规报红。每条例外必须能被单独定位（file + rule + symbol/line），
// 并且带 `expires`（一个可判定的条件，不是日期免责）。
//
// 结构：
//   {
//     "exceptions": [
//       { "rule": "vue-type-declaration", "file": "studio/packages/.../X.vue",
//         "symbol": "Foo", "reason": "……", "plan": "……" }
//     ]
//   }
import { existsSync, readFileSync } from 'node:fs'

export const BASELINE_FILE = 'baseline.json'

export function readBaseline(appRoot, dir) {
  const file = `${appRoot}/${dir}/${BASELINE_FILE}`
  if (!existsSync(file)) return { exceptions: [], file }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return { exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [], file }
  } catch (error) {
    throw new Error(`例外台账解析失败：${file}\n${error.message}`)
  }
}

/** 例外是否命中某条问题：file + rule 必须一致，`symbol` / `line` 提供时进一步收窄。 */
export function matchesException(exception, item) {
  if (exception.rule !== item.rule) return false
  if (exception.file !== item.file) return false
  if (exception.symbol !== undefined && exception.symbol !== item.symbol) return false
  if (exception.line !== undefined && exception.line !== item.line) return false
  return true
}

/** 分成「仍被例外豁免」与「真实违规」；同时报告从未命中的过期例外。 */
export function splitByBaseline(items, exceptions) {
  const used = new Set()
  const violations = []
  for (const item of items) {
    const index = exceptions.findIndex((exception) => matchesException(exception, item))
    if (index >= 0) used.add(index)
    else violations.push(item)
  }
  const stale = exceptions.filter((_, index) => !used.has(index))
  return { violations, stale }
}

/** 例外必须写清为什么与整改路径：缺字段视为台账损坏，不能静默放行。 */
export function validateExceptions(exceptions) {
  const problems = []
  exceptions.forEach((exception, index) => {
    const at = `exceptions[${index}]`
    if (!exception.rule) problems.push(`${at} 缺少 rule`)
    if (!exception.file) problems.push(`${at} 缺少 file`)
    if (!exception.reason) problems.push(`${at} 缺少 reason（为什么现在不改）`)
    if (!exception.plan) problems.push(`${at} 缺少 plan（整改路径）`)
  })
  return problems
}
