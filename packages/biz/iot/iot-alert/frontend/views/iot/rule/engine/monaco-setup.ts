/**
 * 规则文案 TypeScript 回调的 Monaco 装配。
 *
 * 只在用户切到「TypeScript 回调」时动态 import：Monaco 连同 TS worker 是兆级
 * 独立 chunk，规则页首屏不背这份体积。
 *
 * 只补作者需要的 `RuleMessageDatas` 类型；服务端仍会独立编译/执行源码，
 * 编辑器提示不代表存在沙箱。
 */
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker'

;(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'typescript' || label === 'javascript') return new TypeScriptWorker()
    return new EditorWorker()
  },
}

const RULE_MESSAGE_TYPES = `
/**
 * 规则命中时传给 TypeScript 回调的只读数据。
 *
 * facts 是本次求值的全量事实码；同时展开到顶层，所以
 * datas['device.telemetry.temperature'] 与 datas.facts['device.telemetry.temperature']
 * 等价。rootObjectId / rootObjectName / ruleCode / ruleName 是规则与命中对象的身份。
 */
interface RuleMessageDatas {
  rootObjectId: string
  rootObjectName: string
  ruleCode: string
  ruleName: string
  facts: Record<string, unknown>
  value: unknown
  matchedCount: number | null
  totalCount: number | null
  matchRatio: number | null
  [key: string]: unknown
}

type RuleMessageRenderer = (datas: RuleMessageDatas) => string | Promise<string>
`

monaco.typescript.typescriptDefaults.setCompilerOptions({
  target: monaco.typescript.ScriptTarget.ESNext,
  module: monaco.typescript.ModuleKind.ESNext,
  moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
  allowNonTsExtensions: true,
  noImplicitAny: false,
  strict: false,
})
monaco.typescript.typescriptDefaults.addExtraLib(
  RULE_MESSAGE_TYPES,
  'file:///rule-message-datas.d.ts',
)

export { monaco }
