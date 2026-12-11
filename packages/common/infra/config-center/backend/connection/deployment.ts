import { readFile } from 'node:fs/promises'
import type { ServiceToken } from '@zjarlin/cordis-ext/backend'
import type { ConnectionInput } from '../../shared/index.ts'
import type { DatabaseDeployment } from './connection-model.ts'
import { parseConnection } from './connection-policy.ts'

/**
 * 宿主**部署事实**的容器 token：覆盖文件、宿主租户、部署视图、启动连接与连通性自检。
 *
 * 由宿主在服务端入口 `bindInstance(DATABASE_DEPLOYMENT, …)`；浏览器形态与契约夹具
 * 不绑（那里没有 `node:fs`，也没有可改的部署级连接），于是 `ConnectionSettingsService`
 * 构造成功但 `available === false`，Controller 交出 `routeApp: undefined`、
 * `routeAppsOf` 跳过 —— 那三条路径保持 404，而不是「注册了但对谁都 500」。
 *
 * `Symbol.for` 而不是 `Symbol()`：同一进程里多次 `import` 必须得到同一个值，
 * 否则症状是「宿主绑了、服务却解析不到」（与 `GRM_DB` / `AUTH_DEFAULT_TENANT_ID`
 * 同一理由）。
 *
 * 键名保留旧包名：它是**跨进程/跨模块**的注册键，不随源码搬家改变。改名的收益只是
 * 好看，风险却是「宿主与用例各拿一把新钥匙、彼此都解析不到」的静默 404。
 */
export const DATABASE_DEPLOYMENT: ServiceToken<DatabaseDeployment> =
  Symbol.for('zjarlin.database-settings.deployment') as ServiceToken<DatabaseDeployment>

export type { DatabaseDeployment }

/**
 * 读覆盖文件里的连接；不存在时是 `null`（`ENOENT` 是常态，不是错误）。
 *
 * 放在**本文件**而不是服务里：读取覆盖文件是「部署事实」的一部分（与
 * `DatabaseDeployment.file` 同一个概念），而服务要在构造前就被宿主问「有没有覆盖」
 * —— 那一步发生在容器装配之前，宿主只 import 本层，不该顺带拖进
 * `cordis-ext` 的装饰器与 `tgm-ext` 的读写端口。
 *
 * 内容坏掉时抛错而不是当成「没有覆盖」：`null` 的语义是「按部署配置跑」，
 * 把一份写坏的 JSON 归到那一档，症状是「改过的连接悄悄不生效」，而日志里一句
 * 报错都没有。这条抛错在启动期就挡住进程，运维能立刻看到文件路径。
 */
export async function readOverride(file: string): Promise<ConnectionInput | null> {
  let contents: string
  try {
    contents = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  try {
    return parseConnection(JSON.parse(contents))
  } catch {
    throw new Error('数据库连接覆盖文件无效，请由运维修复或移走该文件后重启')
  }
}
