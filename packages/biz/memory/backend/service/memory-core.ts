/**
 * 随心记服务的唯一组合点：持有连接、事务边界、密钥。
 *
 * 三层分工与包内其它文件一致：
 *
 * - `store/` 是**纯函数集合** `(core, session, …)`，不持有连接；
 * - 本文件持有 `Db` 与 `Vault`，给每次调用开一个事务；
 * - `controller/` 只做形状解析与错误映射。
 *
 * ## 为什么每个方法都自己开事务
 *
 * 旧插件是「每个 handler 一个事务」（`service.pool.begin()` 出现在 17 个函数里）。
 * 这里保持同一粒度：一次 HTTP 请求 = 一次事务 = 一次事实。把多个操作合并到一个
 * 事务里会让「领任务」把「建空间」的锁也一起拿着，而这两件事的冲突域完全不同。
 *
 * ## 为什么密钥是懒加载
 *
 * `NOTE_VAULT_KEY` 在宿主启动期不一定已经就位（`--env-file` 的加载顺序），而
 * 未配置时**必须响亮失败**（`vaultKeyOf` 的文案），不能退回空密钥。懒加载让
 * 「配了密钥就工作、没配就 503」两件事都发生在请求期，而且错误文案指向配置项本身。
 * 读取走注入的 `Env`，不直接摸 `process.env`：配置中心覆盖后的值才是唯一真相。
 *
 * ## 可注入覆盖
 *
 * 用例用 `new MemoryCore(db, env)` + `useVault(Vault.of('test'))`：不碰进程环境。
 * 生产装配走 `@Single()` + `@inject(GRM_DB)` + `@inject(ENV)`。
 */
import { ENV, type Env } from '@zjarlin/config-center/backend/env'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { Vault } from '../cipher.ts'
import { storageError } from './errors.ts'
import { createCore, type Core } from '../store/core.ts'
import { memorySql, type MemoryDb, type MemorySession } from '../sql.ts'

@Single()
export class MemoryCore {
  readonly db: MemoryDb
  private vaultCache: Vault | null

  /**
   * `Vault` **不能**写成可选构造参数：Inversify 会把 `Vault` 当成一个要解析的
   * 服务 token，装配期直接 `No bindings found for service: "Vault"`（实测），
   * 整个宿主起不来。用例通过 `useVault()` 换密钥，不是通过构造函数。
   */
  constructor(
    @inject(GRM_DB) db: Db,
    @inject(ENV) private readonly env: Env,
  ) {
    this.db = db
    this.vaultCache = null
  }

  /** 第一次真正要加解密时才读环境变量；错误在请求期以 503 呈现。 */
  get vault(): Vault {
    if (this.vaultCache === null) {
      try {
        this.vaultCache = Vault.of(this.env.get('NOTE_VAULT_KEY'))
      } catch (error) {
        throw storageError(error)
      }
    }
    return this.vaultCache
  }

  /** 用例夹具用：显式换一份密钥。 */
  useVault(vault: Vault): void {
    this.vaultCache = vault
  }

  core(): Core {
    return createCore({ db: this.db, vault: this.vault })
  }

  /** 开一个事务，把 `(core, session)` 交给一段纯函数集合。 */
  async transaction<T>(run: (core: Core, session: MemorySession) => Promise<T>): Promise<T> {
    const core = this.core()
    return this.db.transaction(async (session) => run(core, session))
  }

  /**
   * 只读、单语句的入口（匿名分享页用）。
   *
   * 匿名页没有身份，也不需要原子写；走 `query` 而不是 `transaction()`：
   * 分享过期判定读的是一个快照，与并发写没有关系。但仍然共用同一份 `Core`，
   * 所以解密用途串与业务读侧完全一致。
   */
  async read<T>(run: (core: Core, session: MemorySession) => Promise<T>): Promise<T> {
    const core = this.core()
    const session: MemorySession = {
      sql: {
        rawSql: (text, params) => this.db.client().rawSql(text, params ?? []),
      },
    }
    return run(core, session)
  }
}

export { memorySql }
