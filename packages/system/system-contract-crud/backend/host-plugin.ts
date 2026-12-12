import type { Context } from '@deepseek-ai/cordis'
import {
    CompiletimePlugin,
    Single,
    type CompiletimePluginManifest,
    type CompiletimePluginType,
} from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { CONTRACT_CATALOG, bindContractCatalog } from './contract-snapshot.ts'
import { loadContractCrudCatalog } from './service/contract-catalog.ts'
import { HostGrmCompiletimePlugin } from '@zjarlin/tgm-ext/host-plugin'
import { ENV } from '@zjarlin/config-center/backend/env'
import { createLogger } from '@zjarlin/config-center/backend/logger'

/**
 * 契约驱动 CRUD 的**装配阶段**：把 17 个基址的端点表在路由装配之前算出来。
 *
 * ## 为什么必须是编译期插件，不能放在 Controller 里
 *
 * `ApiController.routeApp` / `routeApps` 是**同步**求值的东西（`routeAppsOf()` 在装配期
 * 一次取齐），而读契约（一条 `select`）与内省表结构（每表一条
 * `information_schema` 查询）都是异步的。两头要接上只有一种做法：让异步那一段
 * 发生在**先于** Controller 构造的阶段，把结果绑成现成的值。
 *
 * 这一位就是那个阶段。它做三件事，顺序不能换：
 *
 * 1. `await loadContractCrudCatalog(grmDb)` —— 读 17 行 `MODEL:*` 契约、内省 17 张表、
 *    顺手把每张表的描述符登记进 `tgm-ext`（`db.useDescriptors`）；
 * 2. `bindContractCatalog(snapshot)` —— 写**模块级**缓存。容器那边有歧义
 *    （`@Single(TOKEN)` 会被类与 Symbol 两个 token 解析，而 `bindInstance` 是替换语义），
 *    所以 `ContractCatalogHolder` 的 getter 直接读模块级变量，绕开容器；
 * 3. `di.bindInstance(CONTRACT_CATALOG, snapshot)` —— 让「谁想知道装没装」能查，
 *    也让 `@inject(CONTRACT_CATALOG)` 的消费方有一份（本包目前只有 Holder 自己）。
 *
 * ## 为什么 `dependsOn` 是 `HostGrmCompiletimePlugin` 而不是 `HostPortsCompiletimePlugin`
 *
 * 它只需要 `GRM_DB` 与一条能连的连接。挂在 ports 后面会让「加一个端口」变成
 * 「可能拖慢路由装配」，而契约目录与端口无因果关系。
 *
 * ## 失败口径：**不抛**
 *
 * `loadContractCrudCatalog()` 对「契约缺行」「表不存在」都不抛，而是进 `skipped`
 * 并在日志里点名。理由在那个函数的注释里：一条契约缺失不该让其余十七个模型的端点
 * 一起消失（而那十七个在 JVM 上是好的）。真正该抛的是**装配事故**（连不上库、
 * 契约表结构不对），那些会从 `db.queries()` 里冒出来。
 *
 * ## 为什么这里要打日志而不是只靠容器里的 `skipped`
 *
 * 容器里的 `skipped` 只有「有人主动去读」时才可见，而运维最先看的是日志。
 * 两个都留：日志给「启动那一刻发生了什么」，容器给「现在这个进程里是什么状态」。
 */
@Single(CompiletimePlugin)
export class ContractCatalogCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: '契约驱动 CRUD 目录',
        description: '读 lowcode_runtime_contract 的 17 份 MODEL 契约、内省真表结构，'
            + '在路由装配之前产出端点表快照。',
    }

    override readonly phase = 'after-app' as const
    // 数据库插件由 `@zjarlin/tgm-ext` 提供；本插件只依赖它的 `GRM_DB` 产物。
    override readonly dependsOn: readonly CompiletimePluginType[] = [HostGrmCompiletimePlugin]

    override async apply(root: Context): Promise<void> {
        const grmDb = root.di.get<Db>(GRM_DB)
        const logger = createLogger(root.di.get(ENV))
        const snapshot = await loadContractCrudCatalog(grmDb)

        // 解绑动作登记在**本插件**的 fiber 上：插件卸载时模块级缓存一起清掉，
        // 否则重新加载契约之后旧的一批规格还活着，症状是「端点还是老的表名」。
        const unbind = bindContractCatalog(snapshot)
        root.effect(() => unbind)

        root.di.bindInstance(CONTRACT_CATALOG, snapshot)

        logger.info('契约驱动 CRUD 目录已装载', {
            models: snapshot.catalog.size,
            descriptors: snapshot.descriptors.length,
            skipped: snapshot.skipped.map((item) => `${item.modelCode}：${item.reason}`),
        })
    }
}
