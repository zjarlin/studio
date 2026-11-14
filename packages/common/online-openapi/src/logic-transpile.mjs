// 调用逻辑的编译器：TypeScript → JS，只去类型、不做类型检查（诊断交给编辑器里的 ts.worker）。
// TypeScript 由宿主注入（组态宿主用 ui 依赖的 typescript 6.x），本包不声明依赖：
// 包一旦自己钉版本，就会和宿主的 ts.worker、vue-tsc 走成两代。
import { LOGIC_SOURCE_MAX } from './logic.mjs'

/** 缓存上限：轮询同一段源码每 2 秒编译一次是浪费，按源码字符串记住最近几次。 */
const CACHE_SIZE = 16

/**
 * @param {object} typescript TypeScript 模块（`import('typescript')` 的默认导出）
 * @returns {(source: string) => string} 源码 → 编译后的 JS（出错直接抛中文原因）
 */
export function createLogicCompiler(typescript) {
  if (!typescript?.transpileModule || !typescript.ScriptTarget) {
    throw new Error('宿主必须提供 TypeScript 编译器（transpileModule）')
  }
  const cache = new Map()
  return function compile(source) {
    const text = typeof source === 'string' ? source.trim() : ''
    if (!text) throw new Error('调用逻辑源码不能为空')
    if (text.length > LOGIC_SOURCE_MAX) {
      throw new Error(`调用逻辑不能超过 ${LOGIC_SOURCE_MAX} 个字符`)
    }
    const cached = cache.get(text)
    if (cached !== undefined) return cached
    const result = typescript.transpileModule(text, {
      fileName: 'api-logic.ts',
      compilerOptions: {
        target: typescript.ScriptTarget.ES2022,
        module: typescript.ModuleKind.ESNext,
        // 沙箱里没有模块加载器：留下 import/export 只会在沙箱报一句看不懂的语法错，
        // 所以在编译这一步就点名拒绝。
        isolatedModules: true,
        removeComments: false
      },
      reportDiagnostics: true
    })
    const diagnostic = result.diagnostics?.find(
      (item) => item.category === typescript.DiagnosticCategory.Error
    )
    if (diagnostic) {
      throw new Error(
        '调用逻辑语法错误：' +
          typescript.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
      )
    }
    const code = String(result.outputText ?? '')
    if (/^[ \t]*(?:import|export)\s/m.test(code)) {
      throw new Error('调用逻辑不能使用 import 或 export，需要的能力请从 input / api / log 取')
    }
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value)
    cache.set(text, code)
    return code
  }
}
