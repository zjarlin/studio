/**
 * 三个 IoT 契约基址的 **Controller 到真库** 闭环。
 *
 * ## 为什么不能只靠 Service 级用例
 *
 * 本包已有 `contract-read.test.ts` / `contract-write.test.ts` 直接调用两个 Service。
 * 那一层能证明 SQL、租户、逻辑删除和响应投影正确，却证明不了下面三件装配事实：
 *
 * 1. `ContractCrudController` 真的把契约里的 page/get/create/update/delete 注册到了对应基址；
 * 2. 路由 handler 的 query / JSON body 真的传到了 Service；
 * 3. 写请求经过路由后真的改变了库里那一行。
 *
 * 这三条任一断开，Service 级用例仍会全绿，而客户端拿到 404、400 或空结果。
 *
 * ## 覆盖范围
 *
 * `/iot/alert-config`、`/iot/scene-rule`、`/iot/push-recipient` 是此前只有契约表静态
 * 断言、没有真实 Controller HTTP 闭环的三条 IoT 基址。每个模型依次走：
 *
 * `POST /create` → `GET /page` → `GET /get` → `PUT /update` → `DELETE /delete`
 *
 * 删除后既通过 page 确认该行不可见，也直接读表确认 `deleted = 1`，避免把
 * 「查询过滤生效」误当成「删除真的落库」。
 *
 * ## 为什么用真 PostgreSQL
 *
 * 夹具与另外三份 Service 级用例共用 `openContractPostgres()`：真迁移建表、真契约行、
 * 真 `tgm-ext`。本文不 mock 数据访问，也不复制路由实现。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { routeSpecsOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import { callRoute } from './support/route-call.ts'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ContractCatalogHolder,
  ContractExcelService,
  ContractReadService,
  ContractWriteService,
  bindContractCatalog,
  loadContractCrudCatalog,
  modelNameOf,
  type ContractCrudCatalog,
  type ContractCrudSpec,
} from '../backend/index.ts'
import { ContractCrudController } from '../backend/controller/contract-crud-controller.ts'
import { adminContext, specOf } from './support/harness.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'

interface HttpCrudCase {
  readonly modelCode: string
  readonly path: string
  readonly create: Readonly<Record<string, unknown>>
  readonly updateName: string
  /** `update` 请求除 `id` / `name` 外必须一起提交的字段（JVM 的业务规则要求）。 */
  readonly updateExtra?: Readonly<Record<string, unknown>>
}

/** 三条此前缺少 Controller HTTP 闭环的 IoT 基址，以及各自最小合法写请求。 */
const CASES: readonly HttpCrudCase[] = [
  {
    modelCode: 'iotAlertConfig',
    path: '/iot/alert-config',
    create: { status: 1, name: 'http-alert-config', level: 1, receiveTypes: [] },
    updateName: 'http-alert-config-updated',
  },
  {
    modelCode: 'iotSceneRule',
    path: '/iot/scene-rule',
    create: { status: 1, name: 'http-scene-rule', triggers: [], actions: [] },
    updateName: 'http-scene-rule-updated',
  },
  {
    modelCode: 'iotPushRecipient',
    path: '/iot/push-recipient',
    create: {
      status: 1,
      name: 'http-push-recipient',
      mobile: '13800000000',
    },
    updateName: 'http-push-recipient-updated',
    // JVM 实测：`iotPushRecipient.update` 只提 `{id,name}` 会回 400
    // 「手机号和邮箱至少填写一项」—— `prepareUpdate` 只看 Draft 里已加载的属性，
    // 未提交的联系方式视为空。所以这一格必须与前端编辑表单同形，把原有联系方式带上。
    updateExtra: { mobile: '13800000000' },
  },
]

let database: ContractDatabase
let catalog: ContractCrudCatalog
let unbind: (() => void) | undefined
const apps = new Map<string, AnyElysia>()

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  const snapshot = await loadContractCrudCatalog(database.db)
  unbind = bindContractCatalog(snapshot)
  catalog = snapshot.catalog

  const read = ContractReadService.of(database.db)
  const write = ContractWriteService.of(database.db, snapshot.catalog)
  const excel = ContractExcelService.of(database.db, read, write)
  const controller = new ContractCrudController(ContractCatalogHolder.fromCurrent(), read, write, excel)

  for (const app of controller.routeApps) {
    apps.set(routeKeyOf(app), app)
  }
}, 300_000)

afterAll(async () => {
  unbind?.()
  await database?.dispose()
}, 600_000)

function specOfCode(modelCode: string): ContractCrudSpec {
  return specOf(catalog, modelCode)
}

function routeAppOf(httpCase: HttpCrudCase): AnyElysia {
  const app = apps.get(httpCase.path)
  if (app === undefined) {
    throw new Error(`Controller 没有注册契约基址 ${httpCase.path}`)
  }
  return app
}

function recordOf(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`期望对象响应，实际是 ${typeof value}`)
  }
  return value as Record<string, unknown>
}

async function call(
  app: AnyElysia,
  path: string,
  method: string,
  query: Readonly<Record<string, string>> = {},
  body?: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const search = new URLSearchParams(query)
  return callRoute(app, {
    method,
    path,
    query: search.toString(),
    ...(body === undefined ? {} : { body }),
    context: adminContext(),
  })
}

function hasRoute(app: AnyElysia, method: string, path: string): boolean {
  return routeSpecsOf(app).some((route) => route.method === method && route.path === path)
}

/** `createRoutePlugin` 把基址放在 Elysia 的 `config.prefix` 上（类型未公开）。 */
function routeKeyOf(app: unknown): string {
  const prefix = (app as { config?: { prefix?: unknown } }).config?.prefix
  return typeof prefix === 'string' ? prefix : ''
}

describe('三个 IoT 契约基址的 Controller 真实 HTTP CRUD', () => {
  for (const httpCase of CASES) {
    test(`${httpCase.modelCode}：page/get/create/update/delete 全部经由路由并真实落库`, async () => {
      const spec = specOfCode(httpCase.modelCode)
      expect(spec.path).toBe(httpCase.path)
      const app = routeAppOf(httpCase)

      // 先钉路由真的存在。Service 单测无法发现漏装或路径写错。
      expect(hasRoute(app, 'GET', `${httpCase.path}/page`)).toBe(true)
      expect(hasRoute(app, 'GET', `${httpCase.path}/get`)).toBe(true)
      expect(hasRoute(app, 'POST', `${httpCase.path}/create`)).toBe(true)
      expect(hasRoute(app, 'PUT', `${httpCase.path}/update`)).toBe(true)
      expect(hasRoute(app, 'DELETE', `${httpCase.path}/delete`)).toBe(true)

      const created = recordOf(await call(app, `${httpCase.path}/create`, 'POST', {}, httpCase.create))
      const id = String(created.id)
      expect(id).toMatch(/^\d+$/)
      expect(created.name).toBe(httpCase.create.name)
      expect(created.tenantId).toBe('2002')

      // page 走契约 queryFields 的 name LIKE 条件，证明请求 query 真的进了读侧。
      const page = recordOf(await call(app, `${httpCase.path}/page`, 'GET', {
        pageNo: '1',
        pageSize: '10',
        name: String(httpCase.create.name),
      }))
      expect(page.total).toBe('1')
      expect(Array.isArray(page.list)).toBe(true)
      const pageRow = recordOf((page.list as readonly unknown[])[0])
      expect(String(pageRow.id)).toBe(id)

      // get 走 ?id=，证明主键从路由参数传到 findOne。
      const fetched = recordOf(await call(app, `${httpCase.path}/get`, 'GET', { id }))
      expect(String(fetched.id)).toBe(id)
      expect(fetched.name).toBe(httpCase.create.name)

      // update 的 1 是受影响行数；随后重新 GET，证明响应不是假成功。
      const updated = await call(app, `${httpCase.path}/update`, 'PUT', {}, {
        id,
        name: httpCase.updateName,
        ...httpCase.updateExtra,
      })
      expect(String(updated)).toBe('1')
      const afterUpdate = recordOf(await call(app, `${httpCase.path}/get`, 'GET', { id }))
      expect(afterUpdate.name).toBe(httpCase.updateName)

      // delete 仍走旧协议的 ?id=；返回 true 之后必须同时满足「接口不可见」和「库里有删除标记」。
      const deleted = await call(app, `${httpCase.path}/delete`, 'DELETE', { id })
      expect(deleted).toBe(true)
      const afterDelete = recordOf(await call(app, `${httpCase.path}/page`, 'GET', {
        pageNo: '1',
        pageSize: '10',
        name: httpCase.updateName,
      }))
      expect(afterDelete.total).toBe('0')
      expect(afterDelete.list).toEqual([])

      const stored = await database.db
        .selects<Record<string, unknown>>(modelNameOf(spec), ['deleted'])
        .whereIn('id', [id])
      expect(stored).toHaveLength(1)
      expect(String(stored[0]?.deleted)).toBe('1')
    }, 120_000)
  }
})
