// 运行期：让生产包也带得动 Vue DevTools。
//
// Vue 3 的 renderer 在模块求值时就调用 setDevtoolsHook()，此时钩子还不存在，
// 于是事件先进 buffer，钩子 3 秒内不出现就丢弃。app:init 在 mount 时发出，
// 因此 installDevTools() 必须在 createApp()/mount() 之前完成。
//
// 传输只走同源 BroadcastChannel（preset: 'broadcast'）：DevTools 客户端是同一
// origin 下的静态页面，不需要 iframe，也不需要给 Vite 开任何接口。
// 生产环境没有 dev server，Vite 专属能力（打开源码、Vite Inspect）一律不注册。

/**
 * 开发服务已经由 vite-plugin-vue-devtools 提供整套 DevTools（浮按钮 + `__devtools__/`），
 * 这里不再二次注册钩子：同一页面两套 hook / 两套 broadcast 通道会互相打架。
 */
const DEV_SERVER_DEVTOOLS = import.meta.env.DEV

/** 运行期是否已初始化；宿主的入口按钮据此判断。「已就绪」标记挂在 window 上，便于热重载复用。 */
const GLOBAL_FLAG = '__ZJARLIN_DEVTOOLS__'

/** 静态客户端在 dist 下的相对位置，与 vite 插件的 outputDir 默认值一致。 */
export const DEVTOOLS_CLIENT_PATH = 'devtools/index.html'

export interface InstallDevToolsOptions {
  /** 宿主按角色/开关算出的结果；false 时不加载任何依赖。 */
  enabled?: boolean
}

export interface DevToolsClientOptions {
  /** 覆盖静态客户端位置（相对 base）；一般不需要改。 */
  clientPath?: string
}

export interface OpenDevToolsOptions extends DevToolsClientOptions {
  /** 窗口名；同名窗口复用，避免每点一次多开一个标签。 */
  windowName?: string
  /** window.open 的 features 串。 */
  features?: string
}

let installPromise: Promise<boolean> | undefined

/** 只用来读写 window 上的标记；不参与业务逻辑。 */
const flags = (): Record<string, unknown> | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as Record<string, unknown>)

/**
 * 注册 DevTools 全局钩子与 RPC 服务。
 *
 * 幂等：重复调用返回同一个 Promise。任何失败都只 warning，不让排查工具拖垮业务。
 */
export const installDevTools = (options: InstallDevToolsOptions = {}): Promise<boolean> => {
  if (options.enabled === false || typeof window === 'undefined') {
    return Promise.resolve(false)
  }
  // dev 交给官方插件，避免重复注册。
  if (DEV_SERVER_DEVTOOLS) {
    return Promise.resolve(true)
  }
  installPromise ??= bootDevTools()
  return installPromise
}

const bootDevTools = async (): Promise<boolean> => {
  try {
    const [{ devtools, createRpcServer, setDevToolsEnv }, { functions }] = await Promise.all([
      import('@vue/devtools-kit'),
      import('@vue/devtools-core')
    ])
    // vitePluginDetected=false：没有 Vite 服务端，客户端不用去找 __devtools__ 接口。
    setDevToolsEnv({ vitePluginDetected: false })
    devtools.init()
    createRpcServer(functions, { preset: 'broadcast' })
    const target = flags()
    if (target) target[GLOBAL_FLAG] = true
    return true
  } catch (error) {
    console.warn('[devtools] Vue DevTools 初始化失败，已跳过（不影响页面运行）。', error)
    return false
  }
}

/** 钩子是否已就绪；未就绪时入口提示用户刷新页面。 */
export const isDevToolsInstalled = (): boolean =>
  DEV_SERVER_DEVTOOLS || flags()?.[GLOBAL_FLAG] === true

/**
 * 客户端地址。
 *
 * 生产：`<base>/devtools/index.html`，由构建期插件从官方包里拷进 dist。
 * 开发：vite-plugin-vue-devtools 自己提供 `__devtools__/`，直接复用。
 * 一律按当前 origin 拼绝对地址——BroadcastChannel 按 origin 隔离，跨域窗口连不上。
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

/**
 * 打开 DevTools 客户端窗口（必须在用户手势里调用，否则会被拦截）。
 * 返回新窗口；被浏览器拦截时返回 null，由宿主提示用户允许弹窗。
 */
export const openDevTools = (options: OpenDevToolsOptions = {}): Window | null => {
  if (typeof window === 'undefined') return null
  const popup = window.open(
    devToolsClientUrl(options),
    options.windowName ?? '__zjarlin_devtools_client__',
    options.features ?? 'popup,width=1440,height=920'
  )
  popup?.focus()
  return popup
}
