// 组态侧接线：把「项目资产库 + 当前项目」翻译成 online-openapi 的端口，
// 再把包的纯函数包成画布需要的读数函数。规则本身只有一份，在 online-openapi 里。
import request from '../host/request'
import { run } from '../runtime/script.mjs'
import {
  fetchApiValues as fetchValues,
  type ApiBinding,
  type ApiBindings,
  type ApiNodeValue
} from '@zjarlin/online-openapi-ui'

export type { ApiBinding, ApiBindings, ApiNodeValue }

/** 单个图元的取值脚本上限，与 scene.mjs 的校验常量一致。 */
const SCRIPT_MAX_STEPS = 20000

/** 按接口标识调用本项目已保存的接口资产；白名单/超时/凭据全在后端。 */
export function invokeProjectApi(
  projectId: string,
  code: string,
  variables: Record<string, unknown>
): Promise<{ status: number; body: string } | undefined> {
  return request
    .post<{ output?: { status: number; body: string } }>({
      url: '/iot/scada-asset/actions',
      params: { projectId },
      data: { type: 'HTTP_REQUEST', apiKey: code, value: variables },
      timeout: 15000
    })
    .then((result) => result?.output)
}

/**
 * 接口取值：同一份接口资产在多个图元上只请求一次，再按各自的取值配置取数。
 * 取值方式二选一：
 * - `path`：`data.trend[0].value` 这类点/下标访问，只读、零执行风险；
 * - `script`：遍历、求和、拼字符串时写一段 VB 风格取值脚本，跑在画布同一个沙箱解释器里。
 * 两者都给时用脚本，因为脚本能表达 path 的全部能力。
 */
export async function fetchApiValues(
  projectId: string,
  bindings: ApiBindings
): Promise<Record<string, ApiNodeValue>> {
  return fetchValues(bindings, {
    invoke: (code, variables) => invokeProjectApi(projectId, code, variables),
    run,
    maxSteps: SCRIPT_MAX_STEPS
  })
}
