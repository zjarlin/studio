import type { Http } from '@zjarlin/platform-http/backend'
import { z } from 'zod'
import type { AreaApi } from './contract.ts'

/** 只索取 tRPC 构造能力，确保与 REST 走同一套 guard 与错误翻译。 */
export type AreaSharedHttp = Pick<Http, 'procedure' | 'router'>

export interface AreaRouterDependencies {
  readonly area: AreaApi
}

/**
 * `tree` 的入参**整体可选**。
 *
 * 之前写成 `z.object({ keyword: z.string().optional() })` 时，不带 `input` 的调用
 * 拿到的是 `undefined`，zod 直接判 `Invalid input: expected object, received undefined`
 * —— 实测（182，`/trpc/area.tree` 无参 GET）回 400。而「不传 keyword = 整棵树」
 * 正是这个端点最常用的形状，也是 Kotlin `get("/tree") { ... }` 的语义。
 *
 * 保留 `keyword: z.string().optional()` 的第二层：传了 input 就必须是对象且
 * keyword 是字符串，不接受 `{"keyword": 1}`。
 */
const TreeInput = z.object({
  keyword: z.string().optional(),
}).optional()

const IpInput = z.object({
  ip: z.string(),
})

const BreadcrumbInput = z.object({
  nodeId: z.string(),
})

const ChangeParentInput = z.object({
  nodeId: z.string(),
  parentId: z.string().nullish(),
})

const MoveInput = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  dropType: z.string(),
})

/**
 * 地区 tRPC router。
 *
 * 五个过程与 REST 端点**同名同参**地映射到同一个 `AreaApi`。tRPC 是新页面的主入口，
 * REST 是旧页面的兼容层；两者共享校验文案（都在 `AreaService` 里），不各写一份。
 *
 * `keyword` 用 `z.string().optional()` 而不是 `z.string().default('')`：
 * `.default` 会让「没传」和「传了空串」变成同一个值，而 `tree()` 的语义里
 * 空串等于不过滤 —— 现在两者行为相同，但类型上保留了这个区别，
 * 将来加「空串 = 明确不返回」时不需要改客户端。
 */
export function createAreaRouter(http: AreaSharedHttp, dependencies: AreaRouterDependencies) {
  const procedure = http.procedure
  const area = dependencies.area
  return http.router({
    tree: procedure
      .input(TreeInput)
      .query(({ input }) => area.tree(input?.keyword ?? null)),
    nameByIp: procedure
      .input(IpInput)
      .query(({ input }) => area.nameByIp(input.ip)),
    breadcrumb: procedure
      .input(BreadcrumbInput)
      .query(({ input }) => area.breadcrumb(input.nodeId)),
    changeParent: procedure
      .input(ChangeParentInput)
      .mutation(({ input }) => area.changeParent({
        nodeId: input.nodeId,
        parentId: input.parentId ?? null,
      })),
    move: procedure
      .input(MoveInput)
      .mutation(({ input }) => area.move({
        sourceId: input.sourceId,
        targetId: input.targetId,
        dropType: input.dropType,
      })),
  })
}
