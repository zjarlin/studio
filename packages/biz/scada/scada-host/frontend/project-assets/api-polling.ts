// 组态侧接线：把「租户资产库」翻译成 online-openapi 的端口，
// 再把包的纯函数包成画布需要的读数函数。规则本身只有一份，在 online-openapi 里。
import { HTML_DOWNLOAD_MAX_BYTES } from '@studio/common/components/canvas-kernel/frontend/core/html-api-bridge'
import {
    fetchApiValues as fetchValues, hostApiRequest, validateApiVariables, type ApiBinding,
    type ApiBindings,
    type ApiNodeValue
} from '@zjarlin/online-openapi-ui'
import { run } from '@zjarlin/scada-evaluator/script.mjs'
import { watch } from 'vue'
import { canvasRequest } from '../api/http'
import { canvasIdentityRevision } from '../host/identity'
import request from '../host/request'
import { configureApiLogicInvoker, disposeApiLogic, runApiLogic } from './api-logic'

export type { ApiBinding, ApiBindings, ApiNodeValue }

/** 单个图元的取值脚本上限，与 scene.mjs 的校验常量一致。 */
const SCRIPT_MAX_STEPS = 20000

/** 按接口标识调用当前租户已保存的接口资产；白名单/超时/凭据全在后端。 */
async function invokeSavedApi(
    code: string,
    variables: Record<string, unknown>,
    options: { signal?: AbortSignal; timeout?: number; download?: boolean; form?: FormData } = {}
): Promise<{ status: number; body: string } | Blob | undefined> {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(code)) throw new Error('接口资产标识不合法')
    validateApiVariables(variables)
    const controller = new AbortController()
    const abort = () => controller.abort(new Error('接口请求已取消或身份已改变'))
    const stop = watch(canvasIdentityRevision(), abort, { flush: 'sync' })
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) abort()
    const timer = setTimeout(() => controller.abort(new Error('接口请求超时')), options.timeout ?? 15000)
    let rejectAbort: () => void = () => { }
    const cancelled = new Promise<never>((_, reject) => {
        rejectAbort = () => reject(controller.signal.reason ?? new Error('接口请求已取消'))
        controller.signal.addEventListener('abort', rejectAbort, { once: true })
        if (controller.signal.aborted) rejectAbort()
    })
    const invoke = async () => {
        controller.signal.throwIfAborted()
        const client = canvasRequest()
        const content = await client.get<Record<string, unknown>>({
            url: `/iot/scada-asset/apis/${encodeURIComponent(code)}`, signal: controller.signal, timeout: options.timeout ?? 15000
        })
        controller.signal.throwIfAborted()
        if (options.form && (content.transport !== 'host' || content.requestType !== 'multipart')) throw new Error('接口未声明宿主multipart上传')
        if (content.transport !== 'host') {
            const result = await request.post<{ output?: { status: number; body: string } }>({
                url: '/iot/scada-asset/actions', data: { type: 'HTTP_REQUEST', apiKey: code, value: variables },
                signal: controller.signal, timeout: options.timeout ?? 15000
            })
            return result?.output
        }
        const resolved = hostApiRequest(content, variables)
        if (content.requestType === 'multipart') {
            if (!(options.form instanceof FormData)) throw new Error('multipart接口必须通过uploadApi提供FormData')
            if (!client.upload) throw new Error('宿主未提供上传请求能力')
            const result = await client.upload({ ...resolved, data: options.form, signal: controller.signal, timeout: options.timeout ?? 15000 })
            controller.signal.throwIfAborted()
            if (result instanceof Blob) throw new Error('上传接口必须返回JSON')
            return { status: 200, body: JSON.stringify(result) ?? 'null' }
        }
        if (content.responseType === 'blob') {
            if (!options.download) throw new Error('下载接口不能用于JSON轮询')
            if (!client.download) throw new Error('宿主未提供下载请求能力')
            const blob = await client.download({ ...resolved, signal: controller.signal, timeout: options.timeout ?? 15000 })
            controller.signal.throwIfAborted()
            if (!(blob instanceof Blob)) throw new Error('下载接口未返回Blob')
            if (blob.size > HTML_DOWNLOAD_MAX_BYTES) throw new Error('下载文件超过16 MiB')
            return blob
        }
        const method = resolved.method as 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head'
        const send = client[method]
        if (!send) throw new Error(`宿主未提供 ${method.toUpperCase()} 请求能力`)
        const response = await send.call(client, { ...resolved, signal: controller.signal, timeout: options.timeout ?? 15000 })
        controller.signal.throwIfAborted()
        if (response instanceof Blob) throw new Error('接口未声明下载响应')
        return { status: 200, body: JSON.stringify(response) ?? 'null' }
    }
    try {
        return await Promise.race([invoke(), cancelled])
    } finally {
        clearTimeout(timer)
        stop()
        options.signal?.removeEventListener('abort', abort)
        controller.signal.removeEventListener('abort', rejectAbort)
    }
}

export async function invokeProjectApi(code: string, variables: Record<string, unknown>, options: { signal?: AbortSignal; timeout?: number } = {}) {
    const response = await invokeSavedApi(code, variables, options)
    if (response instanceof Blob) throw new Error('下载接口不能用于JSON轮询')
    return response
}

/** 作者桥返回业务值；轮询调用仍保留 status/body 协议。 */
export async function invokeSymbolApi(code: string, variables: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const response = await invokeSavedApi(code, variables, { signal, download: true })
    if (!response) throw new Error('接口没有响应')
    if (response instanceof Blob) return response
    if (response.status < 200 || response.status >= 300) throw new Error(`接口请求失败：HTTP ${response.status}`)
    try { return JSON.parse(response.body) } catch { return response.body }
}

// 逻辑沙箱的 `api()` 与图元作者桥共用同一请求与凭据路径；注入只发生一次。
configureApiLogicInvoker((code, variables) => invokeSymbolApi(code, variables))

export async function uploadSymbolApi(code: string, form: FormData, variables: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    if (!(form instanceof FormData)) throw new Error('上传必须使用FormData')
    const response = await invokeSavedApi(code, variables, { signal, form })
    if (!response || response instanceof Blob) throw new Error('上传接口没有JSON响应')
    if (response.status < 200 || response.status >= 300) throw new Error(`上传失败：HTTP ${response.status}`)
    return JSON.parse(response.body)
}

/**
 * 接口取值：同一份接口资产在多个图元上只请求一次，再按各自的取值配置取数。
 * 取值方式二选一：
 * - `path`：`data.trend[0].value` 这类点/下标访问，只读、零执行风险；
 * - `script`：遍历、求和、拼字符串时写一段 VB 风格取值脚本，跑在画布同一个沙箱解释器里。
 * 两者都给时用脚本，因为脚本能表达 path 的全部能力。
 *
 * 接口资产写了调用逻辑时，逻辑先跑一遍，产出的变量表就是 `path` / `script` 的数据源。
 */
export async function fetchApiValues(bindings: ApiBindings): Promise<Record<string, ApiNodeValue>> {
    return fetchValues(bindings, {
        invoke: (code, variables) => invokeProjectApi(code, variables),
        // 端口把 sandbox / options 当透传值（类型上是 unknown），这里收窄回宿主自己的
        // 沙箱形状；`run` 的实现只认这个形状，收窄只发生在这一处边界。
        run: (source, sandbox, options) =>
            run(source, sandbox as Parameters<typeof run>[1], options as Parameters<typeof run>[2]),
        maxSteps: SCRIPT_MAX_STEPS,
        logic: {
            run: (source, input, options) => runApiLogic(source, input, options)
        }
    })
}

/** 图纸卸载时释放逻辑沙箱（iframe + 消息监听）；轮询重启不需要，runner 会复用。 */
export function disposeApiPolling(): void {
    disposeApiLogic()
}
