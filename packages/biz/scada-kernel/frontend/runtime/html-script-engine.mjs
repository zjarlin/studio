// 图元取值脚本引擎：把共用的 VB 风格解释器接到 canvas-kernel 的注入点上。
// 这样「SCRIPT 资产」「接口取值脚本」「图元取值脚本」三者只存在一种语法、一套报错，
// 而 canvas-kernel 本身仍然是零业务依赖（它只认 evaluate / locals 两个函数）。
import { parse, run } from '@zjarlin/scada-evaluator/script.mjs'

/**
 * 收集脚本里的局部变量名：赋值目标、dim、for 变量、标签。
 * 与 assets.mjs 的 scriptReferences 同一套遍历规则，避免两处判定不一致。
 */
function locals(script) {
  const found = new Set()
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    if (node.type === 'assign' && node.target?.type === 'ident') found.add(node.target.name)
    if (node.type === 'dim') found.add(node.name)
    if (node.type === 'for') found.add(node.variable)
    if (node.type === 'label') found.add(node.name)
    Object.values(node).forEach(visit)
  }
  visit(parse(String(script ?? '')))
  return [...found]
}

/**
 * 求值：脚本可读作用域里的所有变量，产出新的变量表。
 * 上限比接口取值更宽松一点——图元脚本只算展示值，不参与控制逻辑。
 */
function evaluate(script, scope) {
  const output = run(
    String(script ?? ''),
    { variables: { ...(scope ?? {}) } },
    { maxSteps: 20000 }
  )
  return output.variables ?? {}
}

export const htmlScriptEngine = { name: 'vb', evaluate, locals }
