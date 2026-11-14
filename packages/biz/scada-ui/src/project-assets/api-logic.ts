// 接口「调用逻辑」（TypeScript）在组态宿主侧的落点：
// 编译用 ui 依赖的 typescript 6.x，执行用 online-openapi 的 opaque-origin iframe 沙箱，
// `api()` 走与图元读取同一个 invokeSavedApi（白名单/凭据/超时仍然后端说了算）。
//
// 端口是懒加载的：没在接口资产里写逻辑的租户不该为它付 TypeScript 的下载与解析成本。
import { createLogicCompiler, createLogicRunner, type ApiLogicRunner } from '@zjarlin/online-openapi-ui'

/** 逻辑沙箱调用 `api(code, vars)` 时使用的宿主请求端口。 */
export type ApiLogicInvoker = (code: string, variables: Record<string, unknown>) => Promise<unknown>

let runner: ApiLogicRunner | undefined
let compiler: ((source: string) => string) | undefined
let invokeApi: ApiLogicInvoker | undefined

/** 由请求装配层注入；逻辑模块不反向 import 具体传输实现。 */
export function configureApiLogicInvoker(invoke: ApiLogicInvoker): void {
  invokeApi = invoke
  runner?.dispose()
  runner = undefined
}

/** 单例：沙箱 iframe 建一次就复用，每次取值重建会丢首帧握手、也慢。 */
function logicRunner(): ApiLogicRunner {
  if (!runner) {
    runner = createLogicRunner({
      // 编译延迟到第一次真的要用 TypeScript：`import('typescript')` 是几 MB 的包。
      compile: async (source) => {
        if (!compiler) {
          const module = await import('typescript')
          compiler = createLogicCompiler(module.default ?? module)
        }
        return compiler(source)
      },
      // 逻辑里 `await api(code, vars)` 拿到的应是业务值（已解析 JSON），
      // 与图元作者桥一致；请求端口由外层装配，逻辑模块不反向 import 传输层。
      invoke: async (code, variables) => {
        if (!invokeApi) throw new Error('接口逻辑缺省请求端口')
        return invokeApi(code, variables)
      }
    })
  }
  return runner
}

/** 跑一次逻辑，产出变量表；错误原样抛出，由轮询侧按节点报错。 */
export function runApiLogic(
  source: string,
  input: { data: unknown; body: string; vars: Record<string, unknown> },
  options?: { signal?: AbortSignal }
) {
  return logicRunner().run(source, input, options)
}

/** 保存前只编译不执行：语法错不该等运行期才暴露。 */
export function prepareApiLogic(source: string): Promise<void> {
  return logicRunner().prepare(source)
}

/** 图纸卸载时拆掉沙箱 iframe 与消息监听。 */
export function disposeApiLogic(): void {
  runner?.dispose()
  runner = undefined
}
