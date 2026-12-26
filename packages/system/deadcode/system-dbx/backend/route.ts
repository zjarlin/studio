/**
 * `/system/dbx` 的四条端点。
 *
 * | 端点 | 方法 | 语义 |
 * | --- | --- | --- |
 * | `/tables` | GET | 当前连接上的用户表（左树） |
 * | `/tables/:table/columns` | GET | 一张表的列（点开左树节点） |
 * | `/query` | POST | 执行一条语句 |
 * | `/health` | GET | 方言 / 上限 / 权限快照 |
 *
 * ## 为什么表名从 URL 原文取，不读 Elysia 的 `params`
 *
 * 与 `system-runtime-crud` / `system-file` 同一条判据（那条注释里有 2026-11-22 的实测表）：
 * `params.table` 对 `%2F` **不解码**，对解码失败的段给 `undefined`。表名是用户库里的
 * 字符串，可以包含 `/`、`%`、中文与引号 —— 交给 `params` 就等于「有些表列不出来」，
 * 而那些表恰恰是最需要看一眼的那些。
 *
 * `/tables/:table/columns` 的路径段下标：`/system/dbx` 是 1、2，`tables` 是 3，
 * 表名是 **4**，`columns` 是 5。
 *
 * ## 为什么没有 `reserved`（未实现端点）清单
 *
 * 这四条全是新端点 —— Kotlin 侧从来没有 SQL 工作台（那是本轮的产品需求，
 * 不是迁移）。旧协议的「路由匹配 → 鉴权 → 参数解析 → 实现」次序里，
 * `reserved` 是为了让「未迁移的端点」仍然表现为 401 而不是 404；
 * 新端点没有那个历史，列一遍反而会给出「这里本该有个端点」的错觉。
 */

import { createRoutePlugin, defineRuntimeRoutes, receiveObjectBody, requirePrincipalOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { SqlWorkbenchApi } from './service/sql-workbench-service.ts'

const ROUTE_KEY = '/system/dbx'

/**
 * 四条端点在接口库里的分栏名（OpenAPI `tags`）。
 *
 * 共用一个词：它们在页面上是同一件事的四步（看表 → 看列 → 写 SQL → 看能力），
 * 一端点一栏会让侧边栏把同一个工作台拆成四张卡片。
 */
const DOC_TAG = 'SQL 工作台'

/** 一条端点的文档字段，直接喂给 `createRoutePlugin` 的 `{ detail }`。 */
function docOf(summary: string): { summary: string; tags: string[] } {
  return { summary, tags: [DOC_TAG] }
}

/** `/tables/:table/columns` 里表名所在的下标（见文件头）。 */
const TABLE_SEGMENT = 4

export function sqlWorkbenchHttpPlugin(service: SqlWorkbenchApi): AnyElysia {
  return createRoutePlugin<HttpContext>(ROUTE_KEY, (app) => {
    defineRuntimeRoutes(app)
      .get(
        '/tables',
        async ({ context }) => ({ tables: await service.tables(context) }),
        docOf('查询当前连接上的用户表'),
      )
      .get(
        '/tables/:table/columns',
        async ({ request, context }) => ({
          columns: await service.columns(context, segmentOf(request, TABLE_SEGMENT)),
        }),
        docOf('查询一张表的列定义'),
      )
      .post(
        '/query',
        async ({ rawBody, context }) => service.query(context, receiveObjectBody(rawBody)),
        docOf('执行一条 SQL（读语句回滚、写语句提交）'),
      )
      .get(
        '/health',
        async ({ context }) => {
          // 取一次主体只为把「未登录」变成 401 而不是「没有权限的 403」：
          // 两者的前端处置不同（前者跳登录，后者只提示）。
          requirePrincipalOf(context)
          return service.health(context)
        },
        docOf('查询工作台的方言、行数上限与权限快照'),
      )
    return app
  })
}

/**
 * 路径里第 `index` 段，已百分号解码；解不开保留原文。
 *
 * 与 `system-file` 的同名函数逐字一致的判据：用 `new URL().pathname` 而不是
 * 手工切 `request.url`（后者会把查询串带进来），解码失败时**保留原文**而不是抛
 * —— 那让「表名里有个孤立的 `%`」变成一次正常的「表不存在」，而不是 500。
 */
function segmentOf(request: Request, index: number): string {
  const segment = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
