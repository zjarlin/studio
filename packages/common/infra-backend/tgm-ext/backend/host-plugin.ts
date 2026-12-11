import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest,
  type CompiletimePluginType,
  type Token,
} from '@zjarlin/cordis-ext/backend'

/**
 * 宿主借给本包的两项能力，各自一个 `Symbol.for` 端口。
 *
 * ## 为什么不是直接从宿主 import
 *
 * 这两个能力的实现都不在本包：实体注册与方言映射是 backend-ts 的宿主事实，
 * 实例槽位是 `@zjarlin/system-api` 的发号器。而这两个包都**反向依赖**本包
 * （`system-api` 注入 `GRM_DB`，`config-center` 注入 `GRM_DB`），
 * 本包一旦 import 它们就成环。环不会报编译错误，只在模块求值顺序上翻车。
 *
 * ## 为什么是两个端口，而不是一个装 5 个字段的对象
 *
 * 槽位那件事只在生产监听形态需要，而 `Env` / 日志档位 / 方言 / `useInstanceSlot`
 * 都只属于宿主。原先那版把它们摊成一个 `GrmHostInput` 接口，等于让本包复制一份
 * 「宿主配置长什么样」—— 宿主每加一个字段本包都要跟着改。
 *
 * 现在：
 * - {@link GRM_REGISTER_MODELS}：宿主的闭包，连连接、方言、`pg` 驱动一起包好；
 * - {@link GRM_CLAIM_INSTANCE_SLOT}：**只在 `listen: true` 时绑定**。端口缺席即
 *   「本形态不需要抢槽位」，于是 `listen` 不再是数据，而是绑定本身的事实。
 *
 * 两个端口都用 `Symbol.for`（与 `GRM_DB`、`SQL_CLIENT` 同一约定）：同一进程里
 * 两次动态 import 必须得到同一个身份，否则「宿主绑了、能力包解析不到」。
 */
export const GRM_REGISTER_MODELS: Token<(root: Context) => Promise<void>> =
  Symbol.for('zjarlin.grm.register-models')

/**
 * 抢一个实例槽位并把它装进发号器；全满返回 `null`。
 *
 * 换槽位（`legacyIdGenerator.useInstanceSlot`）与「记一行日志」都在这份闭包里做完，
 * 因为两者都只认识宿主侧的名字（`system-api` 的单例、`LOG_LEVEL`、`DB_DIALECT`）。
 * 本包只负责两件它自己才有资格判断的事：**什么时候抢**（注册完成之后）、
 * **全满就拒绝启动**（退出码要响亮，不能退到未分配槽位撞号）。
 */
export const GRM_CLAIM_INSTANCE_SLOT: Token<() => Promise<InstanceSlotLease | null>> =
  Symbol.for('zjarlin.grm.claim-instance-slot')

/** 一次实例槽位租约；与 `system-api` 的 `SlotLease` 同形，但不 import 它（会成环）。 */
export interface InstanceSlotLease {
  readonly slot: number
  /** 必须幂等：关停路径可能被调多次。 */
  release(): Promise<void>
}

/**
 * ts-grm 的编译期生命周期插件：把实体声明接进 `Db` 服务，并发布 `GRM_DB`。
 *
 * ## 阶段与依赖
 *
 * - `phase = 'after-app'`：`Db` 要等 `before-app` 的连库完成才建得起来，而管理员
 *   门禁、首个请求这些「第一批发号」的消费者都排在本插件之后。
 * - `dependsOn = []`：需要的两个端口都由 `before-app` 阶段绑定，而该阶段整体先于
 *   `after-app`（见 `resolveCompiletimePluginOrder` 的阶段序）。跨包的类依赖
 *   （`HostDatabaseCompiletimePlugin`）会让本包反过来 import backend-ts —— 正是本文件
 *   存在的理由。**若将来有 `after-app` 阶段的插件也绑定这两个端口，必须补 `dependsOn`。**
 *
 * ## 行为与迁移前逐字一致
 *
 * 顺序仍是「注册实体并发布 `GRM_DB` → 抢槽位 → 登记释放 effect」，失败文案与
 * `listen` 分支语义都没有改；变的只是函数从哪里来。
 */
@Single(CompiletimePlugin)
export class HostGrmCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '宿主 ORM',
    description: '按方言装载 ts-grm 驱动、注册全部实体，并发布 GRM_DB 端口。',
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn: readonly CompiletimePluginType[] = []

  override async apply(root: Context): Promise<void> {
    await root.di.get(GRM_REGISTER_MODELS)(root)

    // 主键发号器的实例槽位：**必须在发布任何端口之前**定下来。
    // 晚于第一个 `legacyIdGenerator.next()` 就换不了（见 `useInstanceSlot` 的抛错），
    // 而第一批号通常产生于管理员凭据门禁或首个请求 —— 两者都排在本插件之后。
    //
    // 端口缺席 = 本形态不抢（契约夹具 `listen: false` 用内存库，没有第二个实例，
    // 抢槽位只会让夹具多一条必须清理的锁）。
    const claim = root.di.get(GRM_CLAIM_INSTANCE_SLOT, { optional: true })
    if (claim === undefined) {
      return
    }

    const lease = await claim()
    if (lease === null) {
      // 全满 → 拒绝启动。退回未分配槽位就是回到「必然撞号」，
      // 而那种失败只在并发写入时偶发 500，没人会联想到 id。
      throw new Error(
        '主键发号器的实例槽位已占满（63 个都在使用）。'
        + '多实例部署请扩大槽位或减少实例数；继续启动会与已运行实例撞主键。',
      )
    }
    // 锁必须活到进程退出：`ctx.effect` 在插件卸载时调它的清理函数。
    // 这是**唯一**的释放点 —— 少了它，进程正常退出后那把锁也要等数据库
    // 回收会话才释放，期间重启的新实例会拿到别的槽位（无害但槽位会漂移）。
    root.effect(() => () => {
      void lease.release()
    })
  }
}
