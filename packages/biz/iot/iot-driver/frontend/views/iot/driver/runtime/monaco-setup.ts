/**
 * 运行时驱动编辑器的 Monaco 装配。
 *
 * 只在抽屉打开时动态 import 这个模块：Monaco 连同 TypeScript worker 以兆计，
 * 不应该进驱动运行时页的首屏。worker 用 `?worker` 交给打包器生成，生产产物里才会
 * 共享 hash 与 publicPath；手写资产路径只在 dev server 成立。
 *
 * 作者面只补事件循环与传输两层类型，不把 `@zjarlin/plc4x-ts` 的整份后端契约
 * 拉进浏览器：可信边界是「运行在采集 worker 主进程」，编辑器提示不能假装它
 * 是一个受限沙箱。
 */
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker'

;(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'typescript' || label === 'javascript') {
      return new TypeScriptWorker()
    }
    return new EditorWorker()
  }
}

/**
 * 作者可见的辅助类型。
 *
 * 与 `source-driver.ts` 的 `PlcDriverAuthorApi` 同形，但只保留作者需要的成员；
 * 多余的声明会让人以为存在 `plc.log()` / 文件访问之类的额外能力。类型只在
 * 编辑器里存在，服务端仍会执行结构校验。
 */
const AUTHOR_TYPES = `
/** 采集 worker 提供的受控地址构造器。 */
interface PlcAuthorAddressInput {
  protocol?: string
  raw: string
  offset: number
  area?: string
  db?: number
  station?: number
  bit?: number
  zeroBased?: boolean
  options?: Record<string, string | number>
}

interface PlcAuthorAddress {
  protocol: string
  raw: string
  offset: number
  [key: string]: unknown
}

interface PlcAuthorSession {
  connect(): Promise<void> | void
  read(request: { address: PlcAuthorAddress; bytes: number; bit: boolean }): Promise<Uint8Array> | Uint8Array
  write(request: { address: PlcAuthorAddress; bytes: number; bit: boolean; payload: Uint8Array }): Promise<void> | void
  close(): void
}

/** 工厂收到的受控能力面。 */
interface PlcAuthorApi {
  address(input: PlcAuthorAddressInput, defaults?: Record<string, unknown>): PlcAuthorAddress
  session<T extends PlcAuthorSession>(session: T): T
  point<T>(point: T): T
}

/** 工厂返回值；服务端会逐字段做结构校验。 */
interface PlcAuthorDriver {
  protocol: string
  transportKind: 'tcp' | 'udp' | 'serial'
  defaultPort?: number
  defaultDataFormat: 'ABCD' | 'DCBA' | 'BADC' | 'CDAB' | string
  capabilities: {
    read: boolean
    write: boolean
    bitRead: boolean
    bitWrite: boolean
    maxBytesPerRequest: number
  }
  connectionHandshake?: boolean
  supportsAuth?: boolean
  connectionParameters?: unknown[]
  connectionParameterExclusions?: string[]
  parseAddress(raw: string, defaults: Record<string, unknown>): PlcAuthorAddress
  createSession(context: Record<string, unknown>): PlcAuthorSession
}

declare function defineDriver(factory: (plc: PlcAuthorApi) => PlcAuthorDriver): (plc: PlcAuthorApi) => PlcAuthorDriver
`

monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
  target: monaco.languages.typescript.ScriptTarget.ESNext,
  module: monaco.languages.typescript.ModuleKind.ESNext,
  moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
  allowNonTsExtensions: true,
  noImplicitAny: false,
  strict: false
})
monaco.languages.typescript.typescriptDefaults.addExtraLib(AUTHOR_TYPES, 'file:///runtime-driver-author-api.d.ts')

export { monaco }
