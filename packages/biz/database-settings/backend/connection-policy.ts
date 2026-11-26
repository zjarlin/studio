import type { ConnectionInput, ConnectionView } from '../shared/index.ts'

/**
 * 连接设置的**纯策略**：校验用户填的值、把它描述成页面能显示的形态。
 *
 * ## 为什么它与 `ConnectionSettingsService` 分成两个文件
 *
 * 这个包的 `backend/route.ts` 保持**运行时中立**：宿主装配在
 * `backend-ts/src/app/assembly.ts` 里**静态** `import { databaseConnectionRouteApp }`，
 * 而契约测试与浏览器验收夹具也会直接 import 它。
 * `route.ts` 校验请求体只需要 `parseConnection`，而
 * `ConnectionSettingsService` 要用 `node:fs/promises`、`node:path`、`node:crypto`
 * 去读写覆盖文件与生成临时名 —— 那些在没有 Node 的宿主里全是 externalized。
 *
 * 实测口径（okm252，Vite 8 / rolldown）：拆分前 `vite build` 对
 * `database-settings/backend/service/connection-settings-service.ts` 报 `node:crypto`、
 * `node:fs/promises`、`node:path` 三条 externalized；拆分后浏览器图里 0 条。
 *
 * 判据是「浏览器里有没有第二份实现」——没有。浏览器形态根本不提供
 * `/system/database-connection` 端点：`createApp` 的 `databaseDeployment` 选项不传即不绑端口
 * （见 `assembly.ts` 里那个条件绑定），Controller 随之交出 `routeApp: undefined`，
 * 因为没有可改的部署级连接。
 */

/** 页面只可指定文件名；不能把 SQLite 的写回目标指向部署目录以外。 */
export function parseConnection(value: unknown): ConnectionInput {
  if (typeof value === 'object' && value !== null && 'dialect' in value) {
    if (value.dialect === 'sqlite' && 'filename' in value && typeof value.filename === 'string'
      && /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,120}\.(?:sqlite3?|db)$/iu.test(value.filename)) {
      return { dialect: 'sqlite', filename: value.filename }
    }
    if (value.dialect === 'postgres' && 'url' in value && typeof value.url === 'string' && value.url.length <= 4096) {
      const url = URL.parse(value.url)
      // 禁止通过 DSN 指定本地证书、Unix socket 或其它驱动专用参数。
      if (url && ['postgres:', 'postgresql:'].includes(url.protocol) && /^[\w.[\]:-]+$/.test(url.hostname)
        && /^\/[\w.%-]+$/.test(url.pathname) && !url.hash
        && [...url.searchParams].every(([key, mode]) => key === 'sslmode' && ['disable', 'require', 'verify-full'].includes(mode))
        && url.searchParams.size <= 1 && url.username && url.password) {
        return { dialect: 'postgres', url: url.href }
      }
    }
  }
  throw new Error('请填写有效的 PostgreSQL 连接串（含账号密码）或 SQLite 文件名')
}

/** 把连接配置收敛成页面显示用的视图；`target` 不含凭据。 */
export function describeConnection(input: ConnectionInput): ConnectionView {
  if (input.dialect === 'sqlite') return { dialect: 'sqlite', target: basenameOf(input.filename) }
  const url = URL.parse(input.url)
  if (!url) throw new Error('部署的 PostgreSQL 地址格式无效')
  return { dialect: 'postgres', target: `${url.host}${url.pathname}` }
}

/**
 * 取文件名最后一段。
 *
 * 不用 `node:path` 的 `basename`：本文件进浏览器产物（见文件头），而 Vite 会把
 * `node:path` 标注成 externalized，调用点变成 `undefined(...)`。
 * 这里的输入来自 `parseConnection` 校验过的 `filename`，形态是裸文件名或
 * POSIX 相对路径，只认 `/` 就够。
 */
function basenameOf(filename: string): string {
  const index = filename.lastIndexOf('/')
  return index === -1 ? filename : filename.slice(index + 1)
}
