// 构建期：把 Vue DevTools 官方客户端拷进 dist，让生产站点也能打开。
//
// 为什么不用 vite-plugin-vue-devtools 的生产模式：它只为 dev server 服务，
// 客户端页面在 node_modules 里，生产站点没有服务器去托管它。这里把它当静态资源
// 复制出来（全部是相对路径，放在任意子路径都能跑），运行期再由 runtime.ts 连上去。
//
// 本插件不改 define：`__VUE_PROD_DEVTOOLS__` 必须由 @vitejs/plugin-vue 的
// features.prodDevtools 打开（它会在自己的 config 钩子里覆盖手写的 define）。
// 插件在构建时校验这一点，漏配直接 warning 而不是产出一个「打开后组件树是空的」站点。
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * 本插件只读取下面这几个 Vite 解析后的配置字段。
 *
 * 刻意不 `import type { Plugin } from 'vite'`：本包以源码形式被宿主（`packages/` 之外）
 * 直接引用，宿主 TS 从本目录向上找不到 `node_modules/vite`，会在宿主的 `vue-tsc` 里报 TS2307。
 * 用结构化契约表达「返回对象是可被 Vite 接受的插件」，既不依赖这条解析路径，
 * 又不是 `any`（宿主 `vite.config.ts` 的 `plugins` 数组仍会校验）。
 */
interface ResolvedConfigLike {
  readonly command: 'build' | 'serve'
  readonly root: string
  readonly base: string
  readonly build: { readonly outDir: string }
  readonly logger: {
    info(message: string): void
    warn(message: string): void
  }
  readonly plugins: readonly { readonly name: string; api?: unknown }[]
}

/** dev server 里本插件只用到 config 与一个静态中间件。 */
interface DevServerLike {
  readonly config: ResolvedConfigLike
  readonly middlewares: { use(handler: DevMiddleware): void }
}

/** dev 中间件用到的响应能力（与 Node 的 ServerResponse 结构兼容）。 */
interface DevtoolsResponse {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body: Buffer): void
}

type DevMiddleware = (
  req: { url?: string },
  res: DevtoolsResponse,
  next: () => void
) => void

/** 与 Vite `Plugin` 兼容的最小形状：Vite 的插件只有 `name` 必填。 */
export interface DevToolsVitePlugin {
  name: string
  configResolved(config: ResolvedConfigLike): void
  configureServer(server: DevServerLike): void
  closeBundle(): void
}

/** 默认输出目录（相对 dist 与 base）。 */
export const DEVTOOLS_OUTPUT_DIR = 'devtools'

/** 需要预压缩的静态资源扩展名；nginx 的 gzip_static 直接读同名 `.gz`。 */
const COMPRESSIBLE = new Set(['.js', '.css', '.html', '.svg', '.json'])

export interface VueDevToolsOptions {
  /** 官方客户端目录；默认从宿主的 `vite-plugin-vue-devtools` 包里取 `client/`。 */
  clientDir?: string
  /** dist 下的子目录；默认 `devtools`。 */
  outputDir?: string
  /** 是否生成 `.gz` 预压缩副本；默认 true。 */
  compress?: boolean
}

interface VuePluginApi {
  options?: { features?: { prodDevtools?: boolean }; isProduction?: boolean }
}

/**
 * 复制 DevTools 客户端 + 校验 `features.prodDevtools`。
 *
 * 找不到客户端时只 warning 并跳过：排查工具缺失不能阻断生产构建。
 */
export const vueDevTools = (options: VueDevToolsOptions = {}): DevToolsVitePlugin => {
  const outputDir = (options.outputDir ?? DEVTOOLS_OUTPUT_DIR).replace(/^\/+|\/+$/g, '')
  let config: ResolvedConfigLike | undefined

  return {
    name: 'zjarlin:devtools-client',

    configResolved(resolved) {
      config = resolved
      // dev 下这一步由 vite-plugin-vue-devtools 自己做，不重复告警。
      if (resolved.command !== 'build') return
      const vuePlugin = resolved.plugins.find((plugin) => plugin.name === 'vite:vue')
      const features = (vuePlugin as { api?: VuePluginApi } | undefined)?.api?.options?.features
      if (!features?.prodDevtools) {
        resolved.logger.warn(
          '[devtools] @vitejs/plugin-vue 未开启 features.prodDevtools：' +
            '生产构建会裁掉 __file / __vueParentComponent，DevTools 打开后组件树是空的。' +
            '请在 vue({ features: { prodDevtools: true } }) 中开启。'
        )
      }
    },

    // dev server 直接把官方客户端目录挂到 `<base>devtools/`：
    // 即使宿主没装 vite-plugin-vue-devtools，入口按钮在开发环境也不会 404。
    configureServer(server) {
      const source = resolveClientDir(server.config, options.clientDir)
      if (!source) return
      const prefix = getDirectoryPrefix(server.config.base, outputDir)
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0]
        if (!pathname.startsWith(prefix)) {
          next()
          return
        }
        const relative = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html'
        const file = path.join(source, relative)
        // 缺失的资源必须 404，不能 next()：落到 Vite 的 SPA 回退会拿到 index.html，
        // DevTools 客户端加载 chunk 时报「Unexpected token '<'」，比 404 更难排查。
        if (!file.startsWith(source) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(Buffer.from('devtools client file not found'))
          return
        }
        writeDevtoolsResponse(res, file)
      })
    },

    closeBundle() {
      if (!config || config.command !== 'build') return
      const source = resolveClientDir(config, options.clientDir)
      if (!source) {
        config.logger.warn(
          '[devtools] 未找到 vite-plugin-vue-devtools 的 client/ 目录，跳过 DevTools 客户端拷贝。' +
            '请在宿主 devDependencies 安装 vite-plugin-vue-devtools，或用 clientDir 指定。'
        )
        return
      }

      // 输出到 outDir 根下，与 Vite 的 index.html / assets/ 同级：Vite 的 base 只影响 URL，
      // 不会在 dist 里再建一层 base 目录（base='/console/' 时 dist 站点整体挂在 /console/）。
      // 这里多建一层 <base>/ 会得到一个谁也不会访问的 dist/console/devtools/。
      const outDir = path.resolve(config.root, config.build.outDir)
      const target = path.join(outDir, outputDir)
      mkdirSync(target, { recursive: true })
      cpSync(source, target, { recursive: true })

      const version = readPackageVersion(source)
      writeFileSync(
        path.join(target, 'version.json'),
        `${JSON.stringify({ client: 'vite-plugin-vue-devtools', version }, null, 2)}\n`,
        'utf8'
      )
      if (options.compress ?? true) {
        compressFiles(target)
      }
      config.logger.info(
        `[devtools] Vue DevTools 客户端已输出到 ${path.relative(config.root, target)}`
      )
    }
  }
}

/** 客户端目录：显式指定 → 宿主 node_modules → 本包所在依赖树。 */
const resolveClientDir = (config: ResolvedConfigLike, explicit?: string): string | undefined => {
  const candidates: string[] = []
  if (explicit) candidates.push(path.resolve(config.root, explicit))
  for (const origin of [path.join(config.root, 'package.json'), import.meta.url]) {
    try {
      const require = createRequire(origin)
      candidates.push(
        path.join(path.dirname(require.resolve('vite-plugin-vue-devtools/package.json')), 'client')
      )
    } catch {
      // 该依赖树里没有这个包，换下一个解析基准。
    }
  }
  return candidates.find((candidate) => existsSync(path.join(candidate, 'index.html')))
}

const readPackageVersion = (clientDir: string): string => {
  try {
    const manifest = path.join(path.dirname(clientDir), 'package.json')
    const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }
    return parsed.version ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

const compressFiles = (dir: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      compressFiles(full)
      continue
    }
    if (!COMPRESSIBLE.has(path.extname(entry.name)) || statSync(full).size < 1024) continue
    writeFileSync(`${full}.gz`, gzipSync(readFileSync(full), { level: 9 }))
  }
}

/** `<base>devtools/` 前缀，dev 与 build 共用；base 可能是 `/app/` 或 `./`。 */
const getDirectoryPrefix = (base: string, dir: string): string => {
  const normalized = !base || base === './' ? '/' : base
  return `${normalized.endsWith('/') ? normalized : `${normalized}/`}${dir}/`
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
}

/** dev 中间件：只读官方客户端目录，不参与业务请求。 */
const writeDevtoolsResponse = (res: DevtoolsResponse, file: string): void => {
  res.setHeader('Content-Type', CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.end(readFileSync(file))
}
