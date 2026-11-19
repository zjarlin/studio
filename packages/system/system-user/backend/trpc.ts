import type { Http } from '@zjarlin/platform-http/backend'
import { z } from 'zod'
import { requireCatalogInstaller } from './access.ts'
import { menuIdOf } from './parameters.ts'
import type { MenuCatalog, MenuCatalogApi } from './contract.ts'

/** 只索取 tRPC 构造能力，确保 REST 与 tRPC 走同一套 guard 与错误翻译。 */
export type MenuSharedHttp = Pick<Http, 'procedure' | 'router'>

export interface MenuRouterDependencies {
  readonly catalog: MenuCatalogApi
}

/**
 * 声明的 zod 形状。
 *
 * 每个字段的类型都与 `contract.ts` 的 `MenuDeclaration` 一一对应，**不用
 * `.passthrough()`**：多出来的键（例如前端未来加的 `metaVersion`）如果能穿过去，
 * 它会被写进 `defaults` JSON 并在下次同步时被当成「人工覆盖」——
 * 于是一份前端升级就能让全站菜单显隐错乱。
 *
 * 数字字段限 int32：Kotlin 侧是 `Int`，超界在那边是 `NumberFormatException`（400），
 * 这里若收下 2^31 就会写出一个 JVM 读不回来的 `sort`。
 */
const DeclarationInput = z.object({
  metaId: z.string(),
  packageName: z.string(),
  name: z.string(),
  component: z.string(),
  componentName: z.string(),
  path: z.string(),
  parentMetaId: z.string().nullable(),
  icon: z.string(),
  sort: z.number().int().min(-2_147_483_648).max(2_147_483_647),
  type: z.number().int().min(-2_147_483_648).max(2_147_483_647),
  visible: z.boolean(),
  status: z.number().int().min(-2_147_483_648).max(2_147_483_647),
  keepAlive: z.boolean(),
  alwaysShow: z.boolean(),
  permission: z.string(),
})

const CatalogInput = z.object({
  schemaVersion: z.number().int(),
  application: z.string(),
  packages: z.array(z.string()),
  menus: z.array(DeclarationInput),
})

/**
 * 编号入参是**字符串**。
 *
 * 菜单主键是 BIGINT（真库里有 `9000000000021`），JSON number 在 2^53 以上会丢精度，
 * 而 `el-tree` 的 `node-key` 拿它做等值比较 —— 丢一位就是「点错的节点」。
 * 与 `system-area` 同一做法：协议里编号一律十进制字符串。
 */
const MenuIdInput = z.object({
  id: z.string(),
})

/**
 * 菜单目录 tRPC router。
 *
 * 三个过程与 REST 端点同名同参地映射到同一个 `MenuCatalogApi`。`synchronize` 是
 * **mutation**：它写库、且不幂等于「只读」（会推进 `applied` 与 `active`），
 * 标成 query 会让 tRPC 的批处理与缓存把它当成可重放请求。
 */
export function createMenuRouter(http: MenuSharedHttp, dependencies: MenuRouterDependencies) {
  const procedure = http.procedure
  const catalog = dependencies.catalog
  return http.router({
    synchronize: procedure
      .input(CatalogInput)
      .mutation(({ input, ctx }) => {
        requireCatalogInstaller(ctx)
        return catalog.synchronize(input as MenuCatalog)
      }),
    hasDefaults: procedure
      .input(MenuIdInput)
      .query(({ input, ctx }) => {
        requireCatalogInstaller(ctx)
        return catalog.hasDefaults(menuIdOf(input.id))
      }),
    reset: procedure
      .input(MenuIdInput)
      .mutation(({ input, ctx }) => {
        requireCatalogInstaller(ctx)
        return catalog.reset(menuIdOf(input.id))
      }),
  })
}
