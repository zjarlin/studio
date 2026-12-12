import type { Context } from '@deepseek-ai/cordis'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ensureBootstrapAdminPassword, type BootstrapAdminResult, type BootstrapConfig } from './bootstrap-password.ts'
import type { PasswordHasher } from './types.ts'

/**
 * 管理员初始凭据门禁的**装配形态**：容器里已有 `GRM_DB`，直接用它。
 *
 * ## 为什么这是认证包的领域逻辑
 *
 * 「管理员还是不是公开种子、要不要在启动前拒绝」是一条认证规则，不是宿主接线。
 * 之前这一段住在 `backend-ts/src/app/host/database/runtime.ts`，宿主为了让门禁
 * 能读表，得自己 `new Context()` + `registerGrmModels()` 造一个临时 `Db`，
 * 再 `finally dispose()` —— 那是第二次装配，注释也承认它「与 `createApp()` 各拼一份
 * 注册清单，一旦两边漂开就是某个端点报 `No metadata for "X"`」。
 *
 * 现在门禁只用**同一条**连接（`GRM_DB` 是 `Db.useConnection()` 借来的那条，
 * 不归本服务关闭）。宿主只提供两项它才有的东西：摘要实现（`Bun.password`）与
 * 两项配置值。模型注册与连接生命周期留在装配层。
 *
 * ## 为什么不是 `@Single()` 后自己 `ctx.effect` 跑
 *
 * `@Single` 的实例化时机由容器决定（而且 `InversifyBackend` 在**每次绑定**后都会
 * eager 实例化已满足依赖的 provider）。门禁必须在**迁移之后、HTTP 监听之前**跑一次，
 * 那是一个启动阶段的事实，由宿主的 `CompiletimePlugin` 声明顺序 —— 所以本类只提供
 * `run(...)`，不自己挂生命周期。
 */
/** 宿主据契约 token 执行门禁。 */
export const BOOTSTRAP_ADMIN_GATE: ServiceToken<BootstrapAdminGate> =
  Symbol.for('zjarlin.system-auth.bootstrap-gate') as ServiceToken<BootstrapAdminGate>

@Single(BOOTSTRAP_ADMIN_GATE)
export class BootstrapAdminGate {
  constructor(@inject(GRM_DB) private readonly db: Db) {}

  /**
   * 跑一次门禁；已有私有口令时返回 `preserved`，仍是公开种子时替换并返回 `replaced`。
   *
   * `persist` 从连接上取一次并 `bind`：sql.js 形态要事务提交后把字节写回文件，
   * 而 `Db` 端口上不暴露「文件在哪」。取不到（PostgreSQL）就是「不需要落盘」。
   */
  /** 把宿主的配置对象收窄成门禁输入，配置键的归属仍由认证包决定。 */
  configOf(env: {
    get(key: 'ADMIN_BOOTSTRAP_PASSWORD' | 'ADMIN_USERNAME'): string | undefined
  }): BootstrapConfig {
    return bootstrapConfigOf(env)
  }

  async run(
    config: BootstrapConfig,
    dependencies: { readonly hasher: PasswordHasher },
  ): Promise<BootstrapAdminResult> {
    const persist = this.db.connection().persist?.bind(this.db.connection())
    return await ensureBootstrapAdminPassword(this.db, config, {
      hasher: dependencies.hasher,
      ...(persist === undefined ? {} : { persist }),
    })
  }
}

/**
 * 门禁的配置读取面：`Env` 的那两个键由宿主传进来，本包不认识宿主的配置对象。
 *
 * 单独一个函数是为了让「缺省登录名」这条规则留在认证包（`BootstrapConfig` 的
 * 注释也说明了这件事），宿主只做字段搬运。
 */
export function bootstrapConfigOf(env: {
  get(key: 'ADMIN_BOOTSTRAP_PASSWORD' | 'ADMIN_USERNAME'): string | undefined
}): BootstrapConfig {
  return {
    ADMIN_BOOTSTRAP_PASSWORD: env.get('ADMIN_BOOTSTRAP_PASSWORD'),
    ADMIN_USERNAME: env.get('ADMIN_USERNAME'),
  }
}

/**
 * 兼容两种装配面：容器根（`root.di.get(BootstrapAdminGate)`）与本服务自身。
 *
 * 这不是「第二个入口」，只是把 `Context` 的用法收在本包里 —— 宿主不该知道
 * 「门禁服务叫什么、要不要 await」。
 */
export async function runBootstrapAdminGate(
  root: Context,
  config: BootstrapConfig,
  dependencies: { readonly hasher: PasswordHasher },
): Promise<BootstrapAdminResult> {
  return await root.di.get(BootstrapAdminGate).run(config, dependencies)
}
