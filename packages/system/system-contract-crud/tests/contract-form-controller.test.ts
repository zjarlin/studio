/**
 * `GET /system/contract/form-option` 的**路由接线**与真契约投影。
 *
 * ## 为什么这条用例必须有库里的真契约
 *
 * 纯映射已经由 `contract-form.test.ts` 用合成属性覆盖了。这一份守的是另外两件事：
 *
 * 1. 控制器真的注册了 `/system/contract/form-option`，且 `?modelCode=` 真的从
 *    **请求 URL** 读出来（`HttpPlugin.handle()` 的形参里没有 query 对象）；
 * 2. 真实迁移里 `MODEL:iotPushRecipient` 的属性排出来是 `name/email/mobile/status`，
 *    而不是「某次改契约之后悄悄变成另一组字段」；
 * 3. 表单目录覆盖全部 `MODEL:*`，所以 `iotScadaAsset` 这类不在 CRUD 清单里的
 *    手写资源仍可查询，`iotAlertConfig` 的字典与多选也走真实字典数据。
 *
 * 两者都只在「真契约 + 真路由」同时在场时才成立，所以这一份和
 * `contract-crud-http.test.ts` 一样用真 PostgreSQL 夹具。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ContractCatalogHolder,
  ContractFormService,
  bindContractCatalog,
  loadContractCrudCatalog,
  type ContractFormColumn,
} from '../backend/index.ts'
import { ContractFormController } from '../backend/controller/contract-form-controller.ts'
import { adminContext } from './support/harness.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'

let database: ContractDatabase | undefined
let unbind: (() => void) | undefined
let controller: ContractFormController

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  const snapshot = await loadContractCrudCatalog(database.db)
  unbind = bindContractCatalog(snapshot)
  controller = new ContractFormController(
    new ContractFormService(database.db, new ContractCatalogHolder()),
  )
}, 300_000)

afterAll(async () => {
  unbind?.()
  await database?.dispose()
}, 600_000)

/** 打一条 GET；`HttpPlugin.handle()` 抛原始错误，这里分两支接住。 */
async function get(
  modelCode: string | null,
): Promise<{ readonly payload?: Record<string, unknown>; readonly error?: string }> {
  const query = new URLSearchParams()
  if (modelCode !== null) {
    query.set('modelCode', modelCode)
  }
  const suffix = query.size === 0 ? '' : `?${query.toString()}`
  const path = '/system/contract/form-option'
  const request = new Request(`http://route.test${path}${suffix}`, { method: 'GET' })
  try {
    const payload = await controller.routeApp.handle({
      request,
      path,
      query,
      context: adminContext(),
    })
    return { payload: payload as Record<string, unknown> }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

function columnsOf(payload: Record<string, unknown> | undefined): readonly ContractFormColumn[] {
  const option = payload?.['option']
  if (option === null || typeof option !== 'object') {
    throw new Error('响应里没有 option 对象')
  }
  const column = (option as { column?: unknown }).column
  if (!Array.isArray(column)) {
    throw new Error('响应里没有 option.column 数组')
  }
  return column as readonly ContractFormColumn[]
}

describe('GET /system/contract/form-option', () => {
  test('只注册这一条路由（不按 18 张表各开一份）', () => {
    const routes = controller.routeApp.routes
      .filter((route) => route.method === 'GET')
      .map((route) => route.path)
    expect(routes).toEqual(['/system/contract/form-option'])
  })

  test('iotPushRecipient：字段、顺序、标签、必填都来自真契约', async () => {
    const { payload, error } = await get('iotPushRecipient')
    expect(error).toBeUndefined()
    expect(payload?.['modelCode']).toBe('iotPushRecipient')
    expect(payload?.['displayName']).toBe('推送人')

    const columns = columnsOf(payload)
    expect(columns.map((column) => column.prop)).toEqual(['name', 'email', 'mobile', 'status'])
    expect(columns.map((column) => column.label)).toEqual(['姓名', '邮箱', '手机号', '状态'])
    // name / status 是 required。status 的 `formControl` 在契约里是 null，投影按
    // Avue 的默认控件（input）给「请输入」；页面要把它改成单选，就**覆盖**这一条
    // 规则（`RecipientForm` 的 status 装饰就是这么做的），而不是指望投影会猜。
    expect(columns[0]?.rules).toEqual([
      { required: true, message: '请输入姓名', trigger: 'blur' },
    ])
    expect(columns[1]?.rules).toBeUndefined()
    expect(columns[2]?.rules).toBeUndefined()
    expect(columns[3]?.rules).toEqual([
      { required: true, message: '请输入状态', trigger: 'blur' },
    ])
    expect(columns.map((column) => column.maxlength)).toEqual([100, 100, 32, undefined])
    // 契约的 orderNo 是 10/20/30/0，投影后 order 必须递减（Avue 按降序排）。
    const orders = columns.map((column) => column.order)
    expect(orders).toEqual([...orders].sort((left, right) => right - left))
  })

  test('post：系统管理域的契约补齐了表单元数据（岗位编码/名称/顺序/状态/备注）', async () => {
    // 这条钉的是「系统管理域的契约原本 formVisible 全为 null」那个缺口：
    // 补完之后 /system/post 的表单才能由 MetadataForm 渲染，而不是手写 el-form。
    // 必填只认 JVM 实测的 code / status —— `name` 在 JVM 上确实可以缺省（实测
    // POST /system/post/create {"code":"…","status":1} 回 200），旧前端表单比后端严。
    const { payload, error } = await get('post')
    expect(error).toBeUndefined()
    expect(payload?.['displayName']).toBe('系统岗位')

    const columns = columnsOf(payload)
    expect(columns.map((column) => column.prop)).toEqual(['code', 'name', 'sort', 'status', 'remark'])
    expect(columns.map((column) => column.label)).toEqual(['岗位编码', '岗位名称', '岗位顺序', '状态', '备注'])
    expect(columns.map((column) => column.type)).toEqual(['input', 'input', 'number', 'select', 'textarea'])
    expect(columns.find((column) => column.prop === 'status')?.dicData).toEqual([
      { label: '开启', value: 1 },
      { label: '关闭', value: 0 },
    ])
    expect(columns.find((column) => column.prop === 'code')?.rules).toEqual([
      { required: true, message: '请输入岗位编码', trigger: 'blur' },
    ])
    expect(columns.find((column) => column.prop === 'status')?.rules).toEqual([
      { required: true, message: '请选择状态', trigger: 'change' },
    ])
    // `name` / `sort` / `remark` 非必填：与 JVM 的写侧校验（required && createWritable）一致。
    for (const prop of ['name', 'sort', 'remark']) {
      expect(columns.find((column) => column.prop === prop)?.rules).toBeUndefined()
    }
  })

  test('id / 审计字段 / tenantId / deleted 都不上表单', async () => {
    const { payload } = await get('iotPushRecipient')
    const props = columnsOf(payload).map((column) => column.prop)
    for (const hidden of ['id', 'createTime', 'updateTime', 'updater', 'creator', 'tenantId', 'deleted']) {
      expect(props).not.toContain(hidden)
    }
  })

  test('目录外的真实契约仍可生成表单：iotScadaAsset 是手写资源，不在 CRUD 清单', async () => {
    const { payload, error } = await get('iotScadaAsset')
    expect(error).toBeUndefined()
    expect(payload?.['displayName']).toBe('组态资产')
    const columns = columnsOf(payload)
    expect(columns.map((column) => column.prop)).toEqual(['name', 'code', 'kind'])
    expect(columns.map((column) => column.label)).toEqual(['名称', '标识', '资产类型'])
    expect(columns.every((column) => column.type === 'input')).toBe(true)
    expect(columns.every((column) => column.addDisabled === true && column.editDisabled === true)).toBe(true)
  })

  test('dictionaryCode 走真实字典：level 单选、receiveTypes 多选', async () => {
    const { payload, error } = await get('iotAlertConfig')
    expect(error).toBeUndefined()
    const columns = columnsOf(payload)
    const level = columns.find((column) => column.prop === 'level')
    expect(level?.type).toBe('select')
    expect(level?.dicData).toEqual([
      { label: '提示 INFO', value: 1 },
      { label: '警告 WARN', value: 3 },
      { label: '错误 ERROR', value: 5 },
    ])
    const receiveTypes = columns.find((column) => column.prop === 'receiveTypes')
    expect(receiveTypes?.type).toBe('select')
    expect(receiveTypes?.multiple).toBe(true)
    expect(receiveTypes?.rules).toEqual([
      { required: true, message: '请选择接收方式', trigger: 'change' },
    ])
    expect(receiveTypes?.dicData).toEqual([
      { label: '短信', value: 1 },
      { label: '邮件', value: 2 },
      { label: '站内信', value: 3 },
      { label: 'WebSocket 弹窗', value: 4 },
    ])
  })

  test('缺 modelCode 是 400（校验）；未知模型是 404（契约不存在）', async () => {
    const missing = await get(null)
    expect(missing.error).toBe('缺少模型编码')
    const unknown = await get('iotNotAContract')
    expect(unknown.error).toBe('契约模型 iotNotAContract 不存在')
  })
})
