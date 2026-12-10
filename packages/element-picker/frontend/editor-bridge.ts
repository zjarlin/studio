// 把「打开源码」从 dev server 侧改到浏览器侧。
//
// 为什么必须改：`vite-plugin-vue-dve-inspector` 与 Vue DevTools 的「在编辑器打开」
// 都是 `fetch('<dev server>/__open-in-editor?file=…')`。这个请求由**跑 vite 的那台机器**
// 处理，于是由它拉起编辑器——浏览器在另一台机器时，打开的是服务器那台的 VS Code。
// 官方没有可配置项能改变这一点（`launchEditor` 只决定用哪个编辑器命令）。
//
// 浏览器侧唯一可行的通道是编辑器协议深链：
//   vscode://file/<绝对路径>
//   vscode://vscode-remote/ssh-remote+<SSH 别名>/<远程绝对路径>
// 由浏览器所在机器上的 VS Code 接收，Remote-SSH 时自动连到对应远程目录。
import {
    editorLinkUrl,
    orderEditorLinks,
    rememberEditorProject,
    type EditorLink,
} from './browser.js'
import { repoRelativeFromInspector } from './location.js'

export interface InspectorEditorBridgeOptions {
    /** 工程路径；第一条是默认动作。省略则不接管（保持官方行为）。 */
    editorLink?: EditorLink | EditorLink[]
    /** dev server 启动目录在仓库内的相对路径；本仓是 `ui`。 */
    viteBase?: string
    /** dev server 侧仓库根绝对路径；绝对路径的 `file` 靠它换算。 */
    devServerRoot?: string
}

/** `__VUE_INSPECTOR__` 的最小形状：只接管 `openInEditor` 与「打开后退出检查态」。 */
interface InspectorLike {
    openInEditor?: (...args: unknown[]) => unknown
    disable?: () => void
}

/** 已接管过就跳过，避免 HMR 反复包装同一次调用。 */
const PATCH_FLAG = '__ZJARLIN_EDITOR_BRIDGE__'

/** 从 inspector 的两种入参形态里取出 `file:line:column`。 */
function readTarget(args: unknown[]): { file: string; line: number; column: number } | null {
    const [first, second, third, fourth] = args
    // DevTools 面板：openInEditor(baseUrl, file, line, column)
    if (typeof first === 'string' && typeof second === 'string' && second) {
        return { file: second, line: Number(third) || 1, column: Number(fourth) || 1 }
    }
    // 元素检查器自身：openInEditor(URL)，file 在查询串里。
    if (first instanceof URL) {
        const raw = first.searchParams.get('file')
        const match = raw?.match(/^(.*):(\d+):(\d+)$/)
        if (match) return { file: match[1], line: Number(match[2]), column: Number(match[3]) }
        if (raw) return { file: raw, line: 1, column: 1 }
    }
    return null
}

/** 以链接默认行为发起到编辑器协议的跳转；脚本赋值会被 Chrome 丢弃。 */
function launch(href: string): void {
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.rel = 'noreferrer'
    anchor.style.display = 'none'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
}

/**
 * 接管元素检查器的「打开源码」，改走浏览器侧的编辑器深链。
 *
 * 幂等：同一个页面重复调用只包装一次。`__VUE_INSPECTOR__` 由官方插件异步挂上，
 * 因此这里轮询一段时间；超时后放弃（生产能力由拾取器自己处理，不依赖本函数）。
 */
export function installInspectorEditorBridge(options: InspectorEditorBridgeOptions = {}): () => void {
    const declared = options.editorLink
        ? Array.isArray(options.editorLink)
            ? options.editorLink
            : [options.editorLink]
        : []
    if (!declared.length || typeof window === 'undefined') return () => { }

    const viteBase = options.viteBase ?? 'ui'
    const devServerRoot = options.devServerRoot
    let stopped = false
    let timer: number | undefined
    let attempts = 0

    const attach = (): void => {
        if (stopped) return
        const inspector = (window as unknown as Record<string, InspectorLike | undefined>)[
            '__VUE_INSPECTOR__'
        ]
        if (!inspector) {
            // 官方插件的 overlay 是异步挂载的，最多等 ~10 秒。
            if (attempts++ > 100) return
            timer = window.setTimeout(attach, 100)
            return
        }
        if ((inspector as Record<string, unknown>)[PATCH_FLAG]) return
            ; (inspector as Record<string, unknown>)[PATCH_FLAG] = true
        // 不调用原实现：原实现就是「让 dev server 去拉起编辑器」这件事本身。
        inspector.openInEditor = (...args: unknown[]): void => {
            const target = readTarget(args)
            if (!target) return
            // 官方实现会先退出检查态（否则页面一直停在「选中高亮」）；这里同样要退。
            inspector.disable?.()
            const links = orderEditorLinks(declared)
            const primary = links[0]
            if (!primary) return
            rememberEditorProject(primary)
            launch(
                editorLinkUrl(primary, {
                    file: repoRelativeFromInspector(target.file, viteBase, devServerRoot),
                    line: target.line,
                    column: target.column,
                })
            )
        }
    }

    attach()
    return () => {
        stopped = true
        if (timer !== undefined) window.clearTimeout(timer)
    }
}
