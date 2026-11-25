// 运行期：让生产包也带得动 Vue DevTools，并提供「页面底部居中的悬浮条 + 页内面板」。
//
// Vue 3 的 renderer 在模块求值时就调用 setDevtoolsHook()，此时钩子还不存在，
// 于是事件先进 buffer，钩子 3 秒内不出现就丢弃。app:init 在 mount 时发出，
// 因此 installDevTools() 必须在 createApp()/mount() 之前完成。
//
// 面板形态与官方 dev overlay 一致：页面底部居中的胶囊按钮，点开是**页内 iframe**，
// 不是 window.open 的独立窗口。
//
// 悬浮入口**默认隐藏**：装好钩子 ≠ 露出胶囊。显隐由「个性化设置 → 开发者工具 →
// 显示底部入口」开关与胶囊上的 `×` 控制（同一个 API，不存在第二份状态），偏好写
// localStorage 并在刷新后保持；隐藏只加 `.hidden`、不拆钩子（钩子只有启动 3 秒窗口）。
//
// 客户端在同一 origin 的 iframe 里会自己选 preset:'iframe'，页面侧只要同时注册
// broadcast 与 iframe 两条通道即可。生产环境没有 dev server，
// Vite 专属能力（打开源码、Vite Inspect）一律不注册。

import type { EditorLink } from '../../element-picker/frontend/browser.ts'

/**
 * 开发服务已经由 vite-plugin-vue-devtools 提供整套 DevTools（浮按钮 + `__devtools__/`），
 * 这里不再二次注册钩子：同一页面两套 hook / 两套通道会互相打架。
 */
const DEV_SERVER_DEVTOOLS = import.meta.env.DEV

/** 运行期是否已初始化；宿主的入口按钮据此判断。「已就绪」标记挂在 window 上，便于热重载复用。 */
const GLOBAL_FLAG = '__ZJARLIN_DEVTOOLS__'

/** 悬浮层的 DOM id：重复打开时复用它，不叠加第二份。 */
const OVERLAY_ID = 'zjarlin-devtools-overlay'

/** 宿主用来同步按钮文案的自定义事件；只带一个布尔，不承载任何业务语义。 */
const PANEL_EVENT = 'zjarlin:devtools-panel'

/** 悬浮入口显隐事件：设置抽屉的开关与胶囊上的关闭按钮都改同一份状态。 */
const BAR_EVENT = 'zjarlin:devtools-bar'

/**
 * 入口显隐偏好的存储键。
 *
 * 按部署前缀隔离：同一 origin 上跑多个管理后台（`/console/`、`/admin/`）时，
 * 隐藏其中一个的排障入口不应该连带隐藏另一个。键里不放 appId，因为本包拿不到宿主配置。
 */
const BAR_STORAGE_KEY = `zjarlin-devtools-bar:${import.meta.env.BASE_URL || '/'}`

/** 静态客户端在 dist 下的相对位置，与 vite 插件的 outputDir 默认值一致。 */
export const DEVTOOLS_CLIENT_PATH = 'devtools/index.html'

/**
 * 编辑器深链配置：**类型本体在拾取器**（`element-picker/frontend/browser.ts` 的 `EditorLink`），
 * 这里只是按 DevTools 的语境换个名字，不维护第二份字段表。
 *
 * 语义只有一条：**永远由当前这台电脑的 VS Code 打开**。浏览器碰不到文件系统，
 * 所以把「工程根的绝对路径」交给编辑器协议，由它拼上仓库内相对路径。
 *
 * 需要配置多条，是因为同一份仓库在不同开发方式下落点不同：
 * 本地 clone 在家目录下，Remote-SSH 的远程开发目录在服务器上（窗口仍在本机）。
 * 与构建机路径无关：CI 在 `/opt/teamcity-agents/...` 构建，本来就对不上任何一条。
 */
export type DevToolsEditorLink = EditorLink

export interface InstallDevToolsOptions {
    /** 宿主按角色/开关算出的结果；false 时不加载任何依赖。 */
    enabled?: boolean
    /**
     * 首次访问（浏览器里还没有显隐偏好）时是否显示底部入口；默认 false。
     *
     * 用户手动显示/隐藏后以浏览器偏好为准，宿主每次传同一个值不会把选择改回去。
     */
    initialVisible?: boolean
    /**
     * 「在编辑器打开」的工程路径；不给就不显示该按钮。
     *
     * 可给多条（本地项目路径 / Remote-SSH 的远程开发项目路径各有自己的 root），
     * 打开它们的始终是这台电脑的 VS Code。第一条是默认动作；
     * 用户在卡片上换过一次后按 origin 记住。
     */
    editorLink?: DevToolsEditorLink | DevToolsEditorLink[]
    /**
     * dev server 启动目录在仓库内的相对路径；默认 `ui`。
     *
     * 只用于把官方检查器给的「相对 dev server」路径换算成仓库相对路径
     * （见 `element-picker` 的 `repoRelativeFromInspector`）。
     */
    viteBase?: string
}

export interface DevToolsClientOptions {
    /** 覆盖静态客户端位置（相对 base）；一般不需要改。 */
    clientPath?: string
}

export interface DevToolsPanelOptions extends DevToolsClientOptions {
    /** 面板初始是否展开；默认 false（先只露出底部胶囊）。 */
    open?: boolean
}

let installPromise: Promise<boolean> | undefined

/** 浏览器侧「打开编辑器」桥接的卸载句柄（dev 下接管官方检查器时用）。 */
let detachInspectorBridge: (() => void) | undefined

/** 宿主传入的编辑器深链；拾取器懒加载时才用到，因此挂在模块作用域而不是 DOM 上。 */
let editorLink: DevToolsEditorLink | DevToolsEditorLink[] | undefined

/** 底部入口当前是否显示；`undefined` = 还没解析过（首次读浏览器偏好）。 */
let barVisible: boolean | undefined

/** 只用来读写 window 上的标记；不参与业务逻辑。 */
const flags = (): Record<string, unknown> | undefined =>
    typeof window === 'undefined' ? undefined : (window as unknown as Record<string, unknown>)

/**
 * 读浏览器里的显隐偏好；没有记录（或存储不可用）时返回 undefined。
 *
 * 只认精确的 'true' / 'false'：其他脏值当作「没有偏好」，回落到宿主给的初始值。
 */
const readBarPreference = (): boolean | undefined => {
    if (typeof localStorage === 'undefined') return undefined
    try {
        const value = localStorage.getItem(BAR_STORAGE_KEY)
        if (value === 'true') return true
        if (value === 'false') return false
        return undefined
    } catch {
        // 隐私模式 / 存储被禁用：不影响功能，只是每次按默认值来。
        return undefined
    }
}

/** 写显隐偏好；存储不可用时静默跳过（当前页面仍然生效）。 */
const writeBarPreference = (visible: boolean): void => {
    if (typeof localStorage === 'undefined') return
    try {
        localStorage.setItem(BAR_STORAGE_KEY, String(visible))
    } catch {
        // 同上：排障工具不能因为存储配额/隐私设置影响业务。
    }
}

/**
 * 注册 DevTools 全局钩子与 RPC 服务。
 *
 * 幂等：重复调用返回同一个 Promise。任何失败都只 warning，不让排查工具拖垮业务。
 */
export const installDevTools = (options: InstallDevToolsOptions = {}): Promise<boolean> => {
    if (typeof window === 'undefined') return Promise.resolve(false)
    // dev 交给官方插件，避免重复注册钩子；但「打开编辑器」必须改到浏览器侧：
    // 官方检查器请求的是 dev server 的 `/__open-in-editor`，会由**跑 vite 的那台机器**
    // 拉起编辑器——浏览器在另一台机器时，打开的是服务端那台的 VS Code。官方没有开关可换。
    //
    // 这段不受 `enabled` 影响：官方检查器在 dev 下本来就对所有人生效（⌥⇧），
    // 我们只是把它的最后一步换成浏览器协议跳转，与「要不要露出我们的面板」无关。
    if (DEV_SERVER_DEVTOOLS) {
        if (options.editorLink && !detachInspectorBridge) {
            void (async () => {
                const { installInspectorEditorBridge } = await import(
                    '../../element-picker/frontend/editor-bridge.ts'
                )
                detachInspectorBridge = installInspectorEditorBridge({
                    editorLink: options.editorLink,
                    viteBase: options.viteBase ?? 'ui'
                })
            })()
        }
        return Promise.resolve(true)
    }
    if (options.enabled === false) {
        return Promise.resolve(false)
    }
    // 只在浏览器里还没有偏好时采用宿主给的初始值；用户显式隐藏过就尊重用户选择。
    if (options.initialVisible !== undefined && readBarPreference() === undefined) {
        barVisible = options.initialVisible
    }
    // 幂等安装，但深链配置可以后到（宿主从运行期配置中心的 devtools.editorLink 读，时机不受限制）。
    editorLink = options.editorLink ?? editorLink
    installPromise ??= bootDevTools()
    return installPromise
}

/** 浏览器侧通道依赖：钩子套件本身（与宿主共用同一份实例）。 */
type DevToolsKit = typeof import('@vue/devtools-kit')

const bootDevTools = async (): Promise<boolean> => {
    try {
        const [kit, core] = await Promise.all([import('@vue/devtools-kit'), import('@vue/devtools-core')])
        registerChannels(kit, core.functions)
        const target = flags()
        if (target) target[GLOBAL_FLAG] = true
        // 钩子必须在这里装好（启动 3 秒窗口），但底部入口按偏好挂载：默认隐藏。
        // 隐藏只收起 DOM，不拆钩子 —— 之后再显示时组件树仍然完整。
        mountOverlay()
        return true
    } catch (error) {
        console.warn('[devtools] Vue DevTools 初始化失败，已跳过（不影响页面运行）。', error)
        return false
    }
}

/**
 * 注册两条 RPC 通道。
 *
 * - `broadcast`：同源独立窗口（历史用法）走 BroadcastChannel；
 * - `iframe`：页内面板走 postMessage（必须先 `setIframeServerContext(iframe)` 再收发）。
 *
 * 两条通道共用一个 function 表：客户端在 iframe 里自己选 preset:'iframe'，
 * 在顶层窗口里选 preset:'broadcast'，页面侧不必猜。
 */
const registerChannels = (kit: DevToolsKit, functions: object): void => {
    // vitePluginDetected=false：没有 Vite 服务端，客户端不用去找 __devtools__ 接口。
    kit.setDevToolsEnv({ vitePluginDetected: false })
    kit.devtools.init()
    kit.createRpcServer(functions, { preset: 'broadcast' })
    // iframe 通道的收发都按需读 context；此时 iframe 还没建也没关系，建好后 set 一次即可。
    kit.createRpcServer(functions, { preset: 'iframe' })
}

/**
 * 开发环境是否由官方插件接管（dev 下已有同款底部浮条，这里不再叠一套）。
 * 入口 UI 据此显示说明而不是按钮。
 */
export const isServerDevToolsActive = (): boolean => DEV_SERVER_DEVTOOLS

/** 钩子是否已就绪；未就绪时入口提示用户刷新页面。 */
export const isDevToolsInstalled = (): boolean =>
    DEV_SERVER_DEVTOOLS || flags()?.[GLOBAL_FLAG] === true

/**
 * 客户端地址。
 *
 * 生产：`<base>/devtools/index.html`，由构建期插件从官方包里拷进 dist。
 * 开发：vite-plugin-vue-devtools 自己提供 `__devtools__/`，直接复用。
 * 一律按当前 origin 拼绝对地址——iframe 与 broadcast 都按 origin 隔离，跨域连不上。
 */
export const devToolsClientUrl = (options: DevToolsClientOptions = {}): string => {
    const base = import.meta.env.BASE_URL || '/'
    const prefix = base.endsWith('/') ? base : `${base}/`
    const relative = import.meta.env.DEV
        ? '__devtools__/'
        : options.clientPath ?? DEVTOOLS_CLIENT_PATH
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin
    return new URL(`${prefix}${relative}`, origin).toString()
}

/* -------------------------------------------------------------------------- */
/* 悬浮层：底部居中的胶囊 + 页内 iframe 面板                                    */
/* -------------------------------------------------------------------------- */

/** 悬浮层里需要反复访问的节点；建一次，之后只改状态。 */
interface Overlay {
    readonly host: HTMLElement
    readonly pill: HTMLElement
    readonly panelButton: HTMLButtonElement
    readonly pickButton: HTMLButtonElement
    /** 拾取激活时在胶囊里显示的说明；不用单独的浮层，避免和底部面板/结果卡片抢位。 */
    readonly status: HTMLElement
    readonly panel: HTMLElement
    readonly slot: HTMLElement
    iframe?: HTMLIFrameElement
    open: boolean
    /** 底部悬浮条是否露出；面板收起时可以连同入口一起隐藏。 */
    visible: boolean
}

/** 拾取器的公开形状：只用到 toggle / active / destroy。 */
interface SourcePickerLike {
    readonly active: boolean
    toggle(): void
    destroy(): void
}

let overlay: Overlay | null = null
let picker: SourcePickerLike | null = null

/**
 * 悬浮层样式。
 *
 * 跑在 Shadow DOM 里：宿主的全局样式（Element Plus 的 reset、暗色变量）都影响不到它，
 * 它也不会污染页面。层级取 2147483000 段，低于浏览器自带选择器浮层，高于业务弹窗。
 */
const OVERLAY_STYLE = `
:host { all: initial; }
.bar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 9999px; background: rgba(17, 24, 39, .92); color: #e6f6ff; box-shadow: 0 10px 30px rgba(2, 10, 25, .45); border: 1px solid rgba(148, 163, 184, .35); backdrop-filter: blur(10px); font: 500 12px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; z-index: 2147483001; user-select: none; }
.bar button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 30px; min-width: 30px; padding: 0 8px; border-radius: 9999px; cursor: pointer; color: inherit; transition: background .15s ease, color .15s ease; }
.bar button:hover { background: rgba(255, 255, 255, .12); }
.bar button:focus-visible { outline: 2px solid #22d3ee; outline-offset: 1px; }
.bar button.active { background: rgba(0, 220, 130, .22); color: #7dffc0; }
.bar button[data-role="panel"] { padding: 0 10px; }
.bar svg { width: 16px; height: 16px; display: block; }
.bar .label { font-size: 12px; letter-spacing: .01em; white-space: nowrap; }
.bar .divider { width: 1px; height: 14px; background: rgba(148, 163, 184, .35); margin: 0 2px; }
.panel { position: fixed; left: 50%; bottom: 58px; transform: translateX(-50%); width: min(1280px, calc(100vw - 24px)); height: min(70vh, 900px); border-radius: 12px; overflow: hidden; background: #fff; box-shadow: 0 24px 60px rgba(2, 10, 25, .45); border: 1px solid rgba(148, 163, 184, .35); z-index: 2147483000; display: none; }
.panel.open { display: block; }
.panel .slot { width: 100%; height: 100%; }
.bar .status { display: none; padding: 0 8px 0 4px; color: #7dffc0; font-size: 11.5px; white-space: nowrap; }
.bar.picking .status { display: inline; }
.bar.hidden { display: none; }
`

const VUE_ICON = `<svg viewBox="0 0 256 198" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="#41B883" d="M204.8 0H256L128 220.8L0 0h97.92L128 51.2L157.44 0h47.36Z"/><path fill="#41B883" d="m0 0l128 220.8L256 0h-51.2L128 132.48L50.56 0H0Z"/><path fill="#35495E" d="M50.56 0L128 133.12L204.8 0h-47.36L128 51.2L97.92 0H50.56Z"/></svg>`

/** 十字准星：与 Chrome / 官方 overlay 的「检查元素」同一个语义。 */
const PICK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r=".5" fill="currentColor"/><path d="M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0m7-9v2m-9 7h2m7 7v2m7-9h2"/></svg>`

/** 关闭：把整个底部入口收起。再打开走「个性化设置 → 开发者工具」。 */
const CLOSE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`

const buildOverlay = (): Overlay => {
    const host = document.createElement('div')
    host.id = OVERLAY_ID
    // 官方 DevTools 自己的检查器会跳过带这个属性的节点；拾取器也按它忽略点击。
    host.setAttribute('data-v-inspector-ignore', 'true')
    host.setAttribute('data-zjarlin-devtools-overlay', '')
    const shadow = host.attachShadow({ mode: 'open' })

    const style = document.createElement('style')
    style.textContent = OVERLAY_STYLE

    // 建出来就带 hidden：默认隐藏是产品默认值，不能出现「先挂上去再藏起来」的一帧。
    // 要不要露出由 mountOverlay() 按浏览器偏好决定。
    const bar = document.createElement('div')
    bar.className = 'bar hidden'

    const panelButton = document.createElement('button')
    panelButton.type = 'button'
    panelButton.dataset.role = 'panel'
    panelButton.title = '打开 / 收起 Vue DevTools 面板'
    panelButton.innerHTML = `${VUE_ICON}<span class="label">Vue DevTools</span>`

    const divider = document.createElement('span')
    divider.className = 'divider'

    const pickButton = document.createElement('button')
    pickButton.type = 'button'
    pickButton.dataset.role = 'pick'
    pickButton.title = '元素拾取：点页面元素查看源码位置（Esc 退出）'
    pickButton.setAttribute('aria-label', '元素拾取')
    pickButton.innerHTML = PICK_ICON

    const closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.dataset.role = 'close'
    closeButton.title = '隐藏开发者工具（可在个性化设置中重新显示）'
    closeButton.setAttribute('aria-label', '隐藏开发者工具')
    closeButton.innerHTML = CLOSE_ICON

    // 拾取提示放在胶囊内部：底部只有一条居中的悬浮条，不再额外浮一层说明。
    // 顺序是「面板 / 拾取 / 提示 / ×」：关闭按钮永远在最右，位置不随状态变化。
    const status = document.createElement('span')
    status.className = 'status'
    status.textContent = '点击元素查看源码位置，Esc 退出'
    bar.append(panelButton, divider, pickButton, status, closeButton)

    const panel = document.createElement('div')
    panel.className = 'panel'
    const slot = document.createElement('div')
    slot.className = 'slot'
    panel.append(slot)

    shadow.append(style, panel, bar)
    // 入口在 createApp() 之前安装，模块脚本执行时 body 一般已存在；
    // 极端情况（head 内联调用）下等 DOM 就绪再挂，避免直接抛错打断业务。
    const attach = (): void => {
        if (!host.isConnected) document.body.append(host)
    }
    if (document.body) attach()
    else document.addEventListener('DOMContentLoaded', attach, { once: true })

    return {
        host,
        pill: bar,
        panelButton,
        pickButton,
        status,
        panel,
        slot,
        open: false,
        // 与上面的 `bar hidden` 一致：挂载后由 mountOverlay() 按偏好覆盖。
        visible: false
    }
}

/** 面板开关同步给宿主（入口按钮文案要用），不承载任何业务数据。 */
const emitPanelState = (open: boolean): void => {
    window.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: { open } }))
}

/** 订阅面板开关；返回取消订阅函数。 */
export const onDevToolsPanelChange = (listener: (open: boolean) => void): (() => void) => {
    const handler = (event: Event): void => {
        listener(Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open))
    }
    window.addEventListener(PANEL_EVENT, handler)
    return () => window.removeEventListener(PANEL_EVENT, handler)
}

/** 入口显隐同步给宿主（设置里的开关 + 胶囊上的关闭按钮同源）。 */
const emitBarState = (visible: boolean): void => {
    window.dispatchEvent(new CustomEvent(BAR_EVENT, { detail: { visible } }))
}

/** 订阅入口显隐；返回取消订阅函数。 */
export const onDevToolsBarChange = (listener: (visible: boolean) => void): (() => void) => {
    const handler = (event: Event): void => {
        listener(Boolean((event as CustomEvent<{ visible?: boolean }>).detail?.visible))
    }
    window.addEventListener(BAR_EVENT, handler)
    return () => window.removeEventListener(BAR_EVENT, handler)
}

/**
 * 解析入口当前是否显示。
 *
 * 优先级：本次页面里显式设置过 → 浏览器偏好 → 默认隐藏。
 * 默认隐藏是产品决定：生产 DevTools 能看到全部组件状态，入口不该在每次打开页面时
 * 盖在业务内容上；需要排障的人从「个性化设置 → 开发者工具」打开一次，之后按偏好记住。
 */
const resolvedBarVisible = (): boolean => barVisible ?? readBarPreference() ?? false

/** 入口当前是否显示；未初始化时为 false。 */
export const isDevToolsBarVisible = (): boolean => resolvedBarVisible()

/**
 * 建 iframe 并把页面侧通道指向它。
 *
 * 顺序不能反：`setIframeServerContext()` 之后通道才知道往哪个窗口 post；
 * 客户端在 iframe 里加载时第一件事就是握手，context 为空会静默丢消息。
 */
const ensureIframe = async (state: Overlay, options: DevToolsClientOptions): Promise<void> => {
    if (state.iframe) return
    await installDevTools()
    const iframe = document.createElement('iframe')
    iframe.id = 'zjarlin-devtools-iframe'
    iframe.title = 'Vue DevTools'
    iframe.setAttribute('data-v-inspector-ignore', 'true')
    // 不设 sandbox：同源面板要读页面侧的 RPC，跨文档限制会让组件树永远空着。
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#fff'
    state.slot.append(iframe)
    state.iframe = iframe
    try {
        const kit = await import('@vue/devtools-kit')
        // 先登记 context 再赋 src：客户端一加载就会握手，context 为空会静默丢消息。
        kit.setIframeServerContext(iframe)
    } catch (error) {
        console.warn('[devtools] 页内面板通道建立失败，面板仍可打开但读不到组件树。', error)
    }
    iframe.src = devToolsClientUrl(options)
}

/** 拾取器：懒加载，只有真的点了十字准星才下载这一小块。 */
const ensurePicker = async (state: Overlay): Promise<SourcePickerLike> => {
    if (picker) return picker
    const { createSourcePicker } = await import('../../element-picker/frontend/browser.ts')
    picker = createSourcePicker({
        // 结果卡片与胶囊同轴，落在「屏幕中央底部」而不是右下角。
        cardPosition: 'bottom-center',
        // 点悬浮条自己不算拾取元素。
        ignore: '[data-zjarlin-devtools-overlay]',
        // 生产站点没有 Vite 的 /__open-in-editor，别给一个点了没反应的按钮。
        editorEndpoint: false,
        // 生产「用本机 VS Code 打开」只能靠编辑器协议深链，工程根由宿主按自己的落点配置。
        editorLink,
        labels: {
            title: '元素定位',
            hint: '点击元素查看源码位置；Esc 退出',
            empty: '该元素没有源码标记：宿主未开启元素标记，或这块 DOM 由第三方组件/JS 动态创建',
            copy: '复制位置',
            copied: '已复制',
            ambiguous: '同名文件，需确认目录'
        },
        onChange: (active) => {
            state.pickButton.classList.toggle('active', active)
            // 拾取提示就挂在胶囊里：底部只有一条居中悬浮条，不再额外浮一层说明。
            state.pill.classList.toggle('picking', active)
        }
    }) as SourcePickerLike
    return picker
}

const togglePicking = async (state: Overlay): Promise<void> => {
    const instance = await ensurePicker(state)
    instance.toggle()
}

/** 面板当前是否展开；未挂载时为 false。 */
export const isDevToolsPanelOpen = (): boolean => Boolean(overlay?.open)

const setOpen = (state: Overlay, open: boolean, options: DevToolsClientOptions): void => {
    state.open = open
    state.panel.classList.toggle('open', open)
    state.panelButton.classList.toggle('active', open)
    if (open) {
        void ensureIframe(state, options)
        // 展开面板时收起拾取器：两者的点击语义冲突（点页面 vs 点面板）。
        if (picker?.active) picker.toggle()
    }
    emitPanelState(open)
}

/**
 * 显示 / 隐藏底部入口（胶囊 + 面板）。
 *
 * 隐藏时连面板一起收起：只藏胶囊、把面板留在屏幕上，等于「按了关闭但没关掉」。
 * 显隐是浏览器偏好，刷新后保持；设置抽屉里的开关和胶囊上的关闭按钮都走这里，
 * 不存在两份状态。
 */
const setBarVisible = (state: Overlay, visible: boolean): void => {
    state.visible = visible
    state.pill.classList.toggle('hidden', !visible)
    if (!visible) {
        if (picker?.active) picker.toggle()
        if (state.open) setOpen(state, false, clientOptions)
    }
    barVisible = visible
    writeBarPreference(visible)
    emitBarState(visible)
}

/** 最近一次显式传入的客户端路径；悬浮条上的按钮复用它，不必重复传参。 */
let clientOptions: DevToolsClientOptions = {}

/**
 * 建立（或复用）底部悬浮条；只建 DOM，不改开合状态。
 *
 * 用函数声明而不是 const：bootDevTools 里要先挂条再返回，函数声明的提升让
 * 调用点与定义点的顺序不影响正确性。
 */
function mountOverlay(): Overlay | null {
    if (typeof window === 'undefined') return null
    // dev 下底部浮条归官方插件；这里再建一份会出现两条并列的入口。
    if (DEV_SERVER_DEVTOOLS) return null
    if (!overlay) {
        const state = buildOverlay()
        state.panelButton.addEventListener('click', () => setOpen(state, !state.open, clientOptions))
        state.pickButton.addEventListener('click', () => void togglePicking(state))
        // 关闭按钮只隐藏入口，不销毁钩子：再次显示时组件树还能用（钩子只有启动 3 秒窗口）。
        const closeButton = state.pill.querySelector<HTMLButtonElement>('[data-role="close"]')
        closeButton?.addEventListener('click', () => setBarVisible(state, false))
        // 首次挂载就按偏好决定露不露出；默认隐藏。
        barVisible = resolvedBarVisible()
        state.visible = barVisible
        state.pill.classList.toggle('hidden', !barVisible)
        overlay = state
    }
    return overlay
}

/** 入口显隐的公开开关：设置面板、「显示开发者工具」按钮都调它。 */
export const setDevToolsBarVisible = (visible: boolean): void => {
    const state = mountOverlay()
    if (!state) return
    setBarVisible(state, visible)
}

export const showDevToolsBar = (): void => setDevToolsBarVisible(true)

export const hideDevToolsBar = (): void => setDevToolsBarVisible(false)

/**
 * 打开页面底部的 DevTools 面板。
 *
 * 幂等：重复调用只会展开同一个面板，不会叠加第二份 DOM。胶囊本身在钩子就绪时
 * 就已经挂好（见 bootDevTools），所以这里只负责展开。
 */
export const openDevToolsPanel = (options: DevToolsPanelOptions = {}): void => {
    const state = mountOverlay()
    if (!state) return
    clientOptions = { clientPath: options.clientPath }
    // 从设置里打开面板时，入口一定同时露出来；否则用户看到面板却找不到关闭/拾取按钮。
    if (!state.visible) setBarVisible(state, true)
    setOpen(state, options.open ?? true, clientOptions)
}

/** 收起面板，保留底部胶囊（随时能再打开）。 */
export const closeDevToolsPanel = (): void => {
    if (!overlay) return
    setOpen(overlay, false, {})
}

/** 入口按钮用：展开/收起一步切换。 */
export const toggleDevToolsPanel = (options: DevToolsPanelOptions = {}): void => {
    if (!overlay || !overlay.visible) {
        openDevToolsPanel({ ...options, open: options.open ?? true })
        return
    }
    setOpen(overlay, !overlay.open, options)
}

/** 彻底卸载悬浮层（一般只在宿主切换身份时用）。 */
export const destroyDevToolsPanel = (): void => {
    picker?.destroy()
    picker = null
    overlay?.host.remove()
    overlay = null
    clientOptions = {}
}
