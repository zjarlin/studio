import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { principal } from '@zjarlin/platform-http-contract/shared'
import {
  ExcelValidationError,
  readWorkbookSheet,
  writeWorkbook,
  type ExcelFile,
} from '@zjarlin/system-api/backend'
import { LoggerExcelService } from '../backend/logger-excel.ts'
import { LoggerReadService, type LoggerModelCode } from '../backend/service/logger-read.ts'
import {
  insertApiAccessLogs,
  insertApiErrorLogs,
  insertLoginLogs,
  insertOperateLogs,
  openLoggerSqlite,
  type LoggerDatabase,
} from './support/database.ts'

/**
 * 四张日志表的 **Excel 三端点**（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 期望值从哪来
 *
 * 全部来自 `wt-jvm-user`（`:48095`，库 `wt_user_probe`，租户 `2002`）的真机实测，
 * 探针在 `/root/wt-probe/logger-excel/`（`mk.py` + `t1.py`…`t7.py`）：
 *
 * | 断言 | JVM 实测 |
 * | --- | --- |
 * | 四个模型**都**有 Excel 三条 | 契约 `exportEnabled` / `importEnabled` 全 true，匿名 401 |
 * | 导出列 = 契约 `exportColumns`（11 / 8 / 16 / 18） | `customExport = false` → 没有 SPI 投影 |
 * | 模板列 = `importColumns ∪ exportColumns`（同数量） | 四张表的两个列表**逐列相同** |
 * | 表头带 `*`（导出也带） | 必填列 `*` 前缀来自模板列的 `required` |
 * | `日志类型` 列是 `100`（数字） | `dictionaryCode` 全是 `null`，不翻标签 |
 * | 导出顺序 `id DESC` | 通用 `page(1, -1, …)`，没有 `defaultOrders` |
 * | 导出带租户 + `deleted <> 1` | 与 `/page` 同一条路径（`LoggerReadService.filtersOf`） |
 * | 空模板导入回 `0` | `data: 0`，不写库 |
 * | 落库 `tenant_id = 2002`、`creator = updater = 1` | `withWriteContext(includeCreator = !updateSupport)` |
 * | 表头不匹配 / 缺必填 / 重复 / 必填空 | 四条 400，文案见 `excel/operations.ts` |
 *
 * ## 三处**有意偏离**（与岗位 / 角色 / 用户同一处置）
 *
 * 1. `updateSupport = true`：JVM 四张表**全是 500** `SaveException$NeitherIdNorKey`
 *    （Jimmer 的 `UPSERT` 要 `@Key`，四张表一个都没有）。本实现按**意图**实现
 *    「整行 INSERT」并在下面钉住「回 1 且行进了库」。
 * 2. 数值强转失败的文案是中文（`Excel 列 日志类型 必须是整数`），JVM 抛
 *    `For input string: "abc"` 的 Java 原文。
 * 3. 模板不带 POI 的 1000 行空样式 / 批注 / 下拉 / 冻结窗格（纯视觉，不进契约），
 *    所以模板的**数据行**是 0 行而不是 1001 行。
 *
 * 分工：本文件证明**语义**（列、行、落库），`backend-ts/tests/contracts/logger.test.ts`
 * 证明**进程内契约**（HTTP 头、401 次序、信封）。
 */

const opened: LoggerDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

interface Harness {
  readonly db: Db
  readonly excel: LoggerExcelService
  readonly read: LoggerReadService
}

async function harness(): Promise<Harness> {
  const database = await openLoggerSqlite()
  opened.push(database)
  const { db } = database
  const { insertLoggerContracts } = await import('./support/database.ts')
  await insertLoggerContracts(db)
  const read = new LoggerReadService(db)
  return { db, excel: new LoggerExcelService(db, read), read }
}

/** 一次导入的上下文：用户 1、租户 2002（与 JVM 实测的落库值一致）。 */
function admin(): HttpContext {
  return {
    principal: principal({ userId: 1, tenantId: '2002' }),
    visitTenantId: '2002',
  }
}

/** 模板/导出解出来的形状：表头按列序展开，数据行按同一列序补空。 */
interface Decoded {
  readonly headers: readonly string[]
  readonly rows: readonly (readonly string[])[]
}

function decode(file: ExcelFile): Decoded {
  const content = readWorkbookSheet(file.bytes)
  const indexes = [...content.headers.keys()].sort((left, right) => left - right)
  return {
    headers: indexes.map((index) => content.headers.get(index) ?? ''),
    rows: content.rows.map((row) => indexes.map((index) => row.values.get(index) ?? '')),
  }
}

/** 断言抛的是 400 类错误且文案逐字相符。 */
async function expectValidationError(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  expect((thrown as Error).message).toBe(message)
  expect(thrown).toBeInstanceOf(ExcelValidationError)
}

/**
 * 从**真模板**起步造一份导入文件：表头直接抄模板（含 `*` 与列序）。
 *
 * 这样这一份测的是「行怎么落库」，而表头判据由各自的反向用例覆盖 ——
 * 与 `system-user/tests/role-excel.test.ts` 的 `importFileOf` 同一手法。
 */
async function importFileOf(
  excel: LoggerExcelService,
  model: LoggerModelCode,
  sheetName: string,
  rows: readonly (readonly string[])[],
): Promise<Uint8Array> {
  const template = await excel.importTemplate(model)
  const titles = decode(template).headers
  return writeWorkbook('import.xls', [{ name: sheetName, titles, rows }])
}

/** 按模板列序把「列名 → 值」摊成一行（没给的列是空串）。 */
function rowOf(headers: readonly string[], values: Readonly<Record<string, string>>): readonly string[] {
  return headers.map((title) => values[title.replace(/^\*/, '')] ?? '')
}

describe('get-import-template：四个模型的列数与表头（契约逐字）', () => {
  test('11 / 8 / 16 / 18 列，文件名与单元格表头逐字对齐契约', async () => {
    const { excel } = await harness()
    const expected: readonly (readonly [LoggerModelCode, string, readonly string[]])[] = [
      [
        'operateLog',
        'OperateLog导入模板.xls',
        [
          '链路追踪编号', '请求方法名', '请求地址', '用户 IP', '浏览器 UA', '操作用户编号',
          '*操作模块类型', '*操作名', '*操作模块业务编号', '*操作内容', '扩展字段',
        ],
      ],
      [
        'loginLog',
        'LoginLog导入模板.xls',
        [
          '链路追踪编号', '请求方法名', '请求地址', '用户 IP', '浏览器 UA',
          '*日志类型', '用户账号', '*登录结果',
        ],
      ],
      [
        'apiAccessLog',
        'ApiAccessLog导入模板.xls',
        [
          '链路追踪编号', '请求方法名', '请求地址', '用户 IP', '浏览器 UA', '*应用名',
          '请求参数', '响应结果', '操作模块', '操作名', '操作分类',
          '*开始请求时间', '*结束请求时间', '*执行时长', '*结果码', '结果提示',
        ],
      ],
      [
        'apiErrorLog',
        'ApiErrorLog导入模板.xls',
        [
          '链路追踪编号', '请求方法名', '请求地址', '用户 IP', '浏览器 UA', '*应用名',
          '*请求参数', '*异常发生时间', '*异常名', '*异常消息', '*异常根消息', '*异常栈轨迹',
          '*异常发生类名', '*异常发生文件', '*异常发生方法', '*异常发生行号', '*处理状态', '处理时间',
        ],
      ],
    ]
    for (const [model, fileName, headers] of expected) {
      const file = await excel.importTemplate(model)
      expect(file.fileName).toBe(fileName)
      // `.xls` → BIFF8（OLE2 复合文档），不是 ZIP。
      expect([...file.bytes.slice(0, 8)]).toEqual(
        [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
      )
      const decoded = decode(file)
      expect(decoded.headers).toEqual(headers)
      // 模板没有示例行、也没有 POI 的 1000 行空样式（有意偏离，见文件头）。
      expect(decoded.rows).toEqual([])
    }
  })

  test('四个模型的工作表名：操作日志 / 登录日志 / 数据 / 数据', async () => {
    const { excel } = await harness()
    for (const [model, sheetName] of [
      ['operateLog', '操作日志'],
      ['loginLog', '登录日志'],
      ['apiAccessLog', '数据'],
      ['apiErrorLog', '数据'],
    ] as const) {
      const file = await excel.importTemplate(model)
      // `readWorkbookSheets` 才拿得到表名（`readWorkbookSheet` 只给第一张的内容）。
      const { readWorkbookSheets } = await import('@zjarlin/system-api/backend')
      const sheets = readWorkbookSheets(file.bytes)
      expect(sheets.map((sheet) => sheet.name)).toEqual([sheetName])
      expect(sheets[0]?.hidden).toBe(false)
    }
  })
})

describe('export-excel：四个模型的列、行序、租户与逻辑删', () => {
  test('导出列 = 模板列（四张表的 import/export 列表在契约里逐列相同）', async () => {
    const { excel } = await harness()
    for (const model of ['operateLog', 'loginLog', 'apiAccessLog', 'apiErrorLog'] as const) {
      const template = decode(await excel.importTemplate(model))
      const exported = decode(await excel.export(model, {}))
      expect(exported.headers).toEqual(template.headers)
    }
  })

  test('文件名：操作日志.xls / 登录日志.xls / ApiAccessLog.xls / ApiErrorLog.xls', async () => {
    const { excel } = await harness()
    const names = await Promise.all(
      (['operateLog', 'loginLog', 'apiAccessLog', 'apiErrorLog'] as const)
        .map(async (model) => (await excel.export(model, {})).fileName),
    )
    expect(names).toEqual(['操作日志.xls', '登录日志.xls', 'ApiAccessLog.xls', 'ApiErrorLog.xls'])
  })

  test('行序是 id DESC；租户过滤 + `deleted <> 1`（与 `/page` 同一条路径）', async () => {
    const { db, excel } = await harness()
    await insertOperateLogs(db, [
      { id: 1000000001, action: 'a', bizId: 1, subType: 's1', type: 't', tenantId: 2002 },
      { id: 1000000002, action: 'b', bizId: 2, subType: 's2', type: 't', tenantId: 2002 },
      { id: 1000000003, action: 'c', bizId: 3, subType: 's3', type: 't', tenantId: 1 },
      { id: 1000000004, action: 'd', bizId: 4, subType: 's4', type: 't', tenantId: 2002, deleted: 1 },
    ])
    const decoded = decode(await excel.export('operateLog', {}, '2002'))
    // 只剩第 1、2 行（别的租户 + 已逻辑删都不出现），且 2 在前。
    expect(decoded.rows.map((row) => row[7])).toEqual(['s2', 's1'])
    // `tenantId = null` 是「没有租户上下文」→ 不加租户条件，仍过滤 `deleted`。
    const all = decode(await excel.export('operateLog', {}, null))
    expect(all.rows.map((row) => row[7])).toEqual(['s3', 's2', 's1'])
  })

  test('`status`-like 的列是**数字原值**，不是字典 label', async () => {
    const { db, excel } = await harness()
    // `loginLog.result = 0` 在 `page-list` 上会翻成「成功」，导出**不翻**。
    await insertLoginLogs(db, [
      { id: 1000000011, logType: 100, result: 0, username: 'admin', tenantId: 2002, userId: 1 },
    ])
    const decoded = decode(await excel.export('loginLog', {}, '2002'))
    expect(decoded.rows[0]?.[5]).toBe('100')
    expect(decoded.rows[0]?.[6]).toBe('admin')
    expect(decoded.rows[0]?.[7]).toBe('0')
  })

  test('日期列按 `yyyy-MM-dd HH:mm:ss` 出（`date-time` 的 `format`）', async () => {
    const { db, excel } = await harness()
    await insertApiAccessLogs(db, [
      { id: 1000000021, applicationName: 'wt', resultCode: 0, duration: 42, tenantId: 2002 },
    ])
    const decoded = decode(await excel.export('apiAccessLog', {}, '2002'))
    // 夹具的 begin/end 是 `2026-11-01 10:00:00` / `…:01`；导出**不**换成 ISO 的 `T`。
    expect(decoded.rows[0]?.[11]).toBe('2026-11-01 10:00:00')
    expect(decoded.rows[0]?.[12]).toBe('2026-11-01 10:00:01')
    expect(decoded.rows[0]?.[13]).toBe('42')
  })

  test('导出条件走 `filtersOf`：`beginTime`/`beginTimeEnd` 成对才过滤', async () => {
    const { db, excel } = await harness()
    await insertApiAccessLogs(db, [
      { id: 1000000021, applicationName: 'wt', resultCode: 0, tenantId: 2002 },
      { id: 1000000022, applicationName: 'wt2', resultCode: 0, tenantId: 2002 },
    ])
    // 只给一端 = 不过滤（JVM 实测，见 `loggerFieldFilters` 的注释）。
    expect(decode(await excel.export('apiAccessLog', { beginTime: ['2026-11-01 10:00:01'] }, '2002')).rows)
      .toHaveLength(2)
    // 两端都给、且区间把两行都排除掉 → 0 行。
    expect(decode(await excel.export('apiAccessLog', {
      beginTime: ['2027-01-01 00:00:00'],
      beginTimeEnd: ['2027-01-02 00:00:00'],
    }, '2002')).rows).toHaveLength(0)
  })

  test('API 日志列表与导出都按契约字段顺序报错，日期上界使用实体属性名', async () => {
    const { read, excel } = await harness()
    const time = '2026-12-01T00:00:00'
    for (const [model, conditions, property] of [
      ['apiAccessLog', { beginTime: [time], beginTimeEnd: ['bad'] }, 'beginTime'],
      ['apiAccessLog', { endTime: ['bad'], duration: ['bad'], beginTimeEnd: ['bad'], beginTime: [time] }, 'beginTime'],
      ['apiAccessLog', { endTime: ['bad'], duration: ['bad'] }, 'duration'],
      ['apiErrorLog', { exceptionTime: [time], exceptionTimeEnd: ['bad'] }, 'exceptionTime'],
      ['apiErrorLog', { processStatus: ['bad'], exceptionTimeEnd: ['bad'], exceptionTime: [time] }, 'exceptionTime'],
      ['apiErrorLog', { exceptionTime: [time], exceptionTimeEnd: ['bad'], exceptionLineNumber: ['bad'] }, 'exceptionLineNumber'],
    ] as const) {
      const expected = { message: `请求参数 ${property} 格式错误` }
      await expect(read.findPage(model, 1, 10, conditions, '2002')).rejects.toMatchObject(expected)
      await expect(excel.export(model, conditions, '2002')).rejects.toMatchObject(expected)
    }
  })

  test('登录日志列表与导出按 logType、status、userId 顺序校验，状态值区分大小写', async () => {
    const { db, read, excel } = await harness()
    for (const [conditions, message] of [
      [{ userId: ['bad'], status: ['invalid'] }, '请求参数 status 取值无效'],
      [{ status: ['invalid'], userId: ['bad'] }, '请求参数 status 取值无效'],
      [{ status: ['invalid'], logType: ['bad'] }, '请求参数 logType 格式错误'],
      [{ status: ['true'], userId: ['bad'] }, '请求参数 id 格式错误'],
      [{ status: ['TRUE'] }, '请求参数 status 取值无效'],
      [{ status: ['False'] }, '请求参数 status 取值无效'],
    ] as const) {
      await expect(read.findPage('loginLog', 1, 10, conditions, '2002')).rejects.toMatchObject({ message })
      await expect(excel.export('loginLog', conditions, '2002')).rejects.toMatchObject({ message })
    }
    await insertLoginLogs(db, [
      { id: 1, logType: 100, result: 0, username: 'success', tenantId: 2002 },
      { id: 2, logType: 100, result: 3, username: 'failure', tenantId: 2002 },
      { id: 3, logType: 100, result: -1, username: 'negative', tenantId: 2002 },
    ])
    for (const [status, username] of [[' true ', 'success'], ['false', 'failure']] as const) {
      const conditions = { status: [status] }
      const page = await read.findPage('loginLog', 1, 10, conditions, '2002')
      expect(page.list.map((row) => row.username)).toEqual([username])
      const { rows } = decode(await excel.export('loginLog', conditions, '2002'))
      expect(rows).toHaveLength(1)
      expect(rows[0]).toContain(username)
    }
  })

  test('日志列表与导出的编号格式错误区分关联目标主键和普通标量', async () => {
    const { read, excel } = await harness()
    for (const [model, parameter, property] of [
      ['operateLog', 'bizId', 'bizId'],
      ['operateLog', 'userId', 'userId'],
      ['loginLog', 'userId', 'id'],
      ['apiAccessLog', 'userId', 'id'],
      ['apiErrorLog', 'userId', 'id'],
      ['apiErrorLog', 'processUserId', 'id'],
    ] as const) {
      for (const value of ['bad', '9223372036854775808']) {
        const conditions = { [parameter]: [value] }
        const expected = { message: `请求参数 ${property} 格式错误` }
        await expect(read.findPage(model, 1, 10, conditions, '2002')).rejects.toMatchObject(expected)
        await expect(excel.export(model, conditions, '2002')).rejects.toMatchObject(expected)
      }
    }
  })

  test('导出走的是 `pageRows(1, -1)`：不写 1000 行空样式，也不截断', async () => {
    const { db, excel } = await harness()
    await insertOperateLogs(db, Array.from({ length: 120 }, (_, index) => ({
      id: 1000000001 + index,
      action: 'a',
      bizId: index,
      subType: `s${index}`,
      type: 't',
      tenantId: 2002,
    })))
    const decoded = decode(await excel.export('operateLog', {}, '2002'))
    expect(decoded.rows).toHaveLength(120)
  })
})

describe('import：行怎么落库（审计列、租户、事务）', () => {
  test('一行合法 → 回 1，落库 `tenant_id = 2002`、`creator = updater = 1`', async () => {
    const { db, excel } = await harness()
    const file = await importFileOf(excel, 'operateLog', '操作日志', [[
      '', '', '', '', '', '',
      '1', '导入操作', '99001', 'login', '',
    ]])
    expect(await excel.import('operateLog', file, false, admin())).toBe(1)
    const rows = await db.connection().query<Record<string, unknown>>(
      'SELECT action, biz_id, sub_type, type, tenant_id, creator, updater, deleted'
        + ' FROM system_operate_log',
    )
    expect(rows.rows).toHaveLength(1)
    expect(rows.rows[0]).toMatchObject({
      action: 'login',
      biz_id: 99001,
      sub_type: '导入操作',
      type: '1',
      // 最关键的一条：`tenantId` 不在 Excel 列里，只能来自上下文。漏了它，
      // 这一行在 `/page` 上**永远查不到**（读侧每条都带 `tenant_id = <访问租户>`）。
      tenant_id: 2002,
      creator: 1,
      updater: 1,
      deleted: 0,
    })
  })

  test('空模板（只有表头）→ 0，且不写库（也不开会话）', async () => {
    const { db, excel } = await harness()
    for (const model of ['operateLog', 'loginLog', 'apiAccessLog', 'apiErrorLog'] as const) {
      expect(await excel.import(model, await importFileOf(excel, model, 'x', []), false, admin())).toBe(0)
    }
    const count = await db.connection().query<{ n: unknown }>(
      'SELECT (SELECT COUNT(*) FROM system_operate_log) AS n',
    )
    expect(Number(count.rows[0]?.n)).toBe(0)
  })

  test('表头判据四条：不匹配 / 缺必填 / 重复 / 必填单元格为空', async () => {
    const { excel } = await harness()
    const template = decode(await excel.importTemplate('loginLog'))
    const titles = template.headers
    const sheet = (headers: readonly string[], rows: readonly (readonly string[])[]): Uint8Array =>
      writeWorkbook('bad.xls', [{ name: '登录日志', titles: headers, rows }])

    // ① 表头与契约无关 → 400（文案带空格，逐字对齐 Kotlin）。
    await expectValidationError(
      excel.import('loginLog', sheet(['甲', '乙'], []), false, admin()),
      'Excel 表头与当前实体不匹配',
    )
    // ② 缺必填表头 → 点名那一列。
    await expectValidationError(
      excel.import('loginLog', sheet(titles.filter((title) => !title.includes('日志类型')), []), false, admin()),
      'Excel 缺少必填表头：日志类型',
    )
    // ③ 重复表头 → 点名那一列。
    await expectValidationError(
      excel.import('loginLog', sheet([...titles, '登录结果'], []), false, admin()),
      'Excel 表头重复：登录结果',
    )
    // ④ 必填单元格空 → 报**行号**（第 2 行 = 第一条数据）。
    await expectValidationError(
      excel.import('loginLog', sheet(titles, [rowOf(titles, { 登录结果: '0' })]), false, admin()),
      'Excel 第2行必填字段不能为空：日志类型',
    )
  })

  test('`*` 前缀可带可不带、列序可任意、多余未知列被忽略', async () => {
    const { db, excel } = await harness()
    const template = decode(await excel.importTemplate('loginLog')).headers
    const values = { 日志类型: '100', 登录结果: '0', 用户账号: 'admin' }

    // ① 去掉 `*`。
    expect(await excel.import('loginLog', writeWorkbook('a.xls', [{
      name: '登录日志',
      titles: template.map((title) => title.replace(/^\*/, '')),
      rows: [rowOf(template, values)],
    }]), false, admin())).toBe(1)

    // ② 列序完全打乱（把两个必填列挪到最前）。
    const shuffled = [template[5]!, template[7]!, ...template.filter((_, index) => index !== 5 && index !== 7)]
    expect(await excel.import('loginLog', writeWorkbook('b.xls', [{
      name: '登录日志',
      titles: shuffled,
      rows: [rowOf(shuffled, values)],
    }]), false, admin())).toBe(1)

    // ③ 多一列未知表头。
    expect(await excel.import('loginLog', writeWorkbook('c.xls', [{
      name: '登录日志',
      titles: [...template, '未知列'],
      rows: [[...rowOf(template, values), 'zzz']],
    }]), false, admin())).toBe(1)

    const count = await db.connection().query<{ n: unknown }>(
      'SELECT COUNT(*) AS n FROM system_login_log',
    )
    expect(Number(count.rows[0]?.n)).toBe(3)
  })

  test('类型强转失败 → 中文 400（有意偏离：JVM 是 Java 原文）', async () => {
    const { excel } = await harness()
    const titles = decode(await excel.importTemplate('loginLog')).headers
    await expectValidationError(
      excel.import('loginLog', writeWorkbook('t.xls', [{
        name: '登录日志',
        titles,
        rows: [rowOf(titles, { 日志类型: 'abc', 登录结果: '0' })],
      }]), false, admin()),
      'Excel 列 日志类型 必须是整数',
    )
  })

  test('0 字节 / 垃圾字节 → 平台层的两条文案', async () => {
    const { excel } = await harness()
    await expectValidationError(
      excel.import('loginLog', new Uint8Array(0), false, admin()),
      'Excel 文件不能为空',
    )
    await expectValidationError(
      excel.import('loginLog', new TextEncoder().encode('not-an-excel'), false, admin()),
      'Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件',
    )
  })

  test('`.xlsx` 上传也认（POI 与这里一样只看内容，不看文件名）', async () => {
    const { db, excel } = await harness()
    const titles = decode(await excel.importTemplate('loginLog')).headers
    const bytes = writeWorkbook('import.xlsx', [{
      name: '登录日志',
      titles,
      rows: [rowOf(titles, { 日志类型: '100', 登录结果: '0' })],
    }])
    expect(await excel.import('loginLog', bytes, false, admin())).toBe(1)
    const count = await db.connection().query<{ n: unknown }>(
      'SELECT COUNT(*) AS n FROM system_login_log',
    )
    expect(Number(count.rows[0]?.n)).toBe(1)
  })

  test('`updateSupport = true` 走 INSERT（JVM 缺陷，不复制 500），`creator` 不写', async () => {
    const { db, excel } = await harness()
    const titles = decode(await excel.importTemplate('loginLog')).headers
    const file = writeWorkbook('u.xls', [{
      name: '登录日志',
      titles,
      rows: [rowOf(titles, { 日志类型: '100', 登录结果: '0' })],
    }])
    expect(await excel.import('loginLog', file, true, admin())).toBe(1)
    const rows = await db.connection().query<Record<string, unknown>>(
      'SELECT creator, updater, tenant_id FROM system_login_log',
    )
    // `withWriteContext(includeCreator = !updateSupport)`：upsert 分支不写 `creator`。
    expect(rows.rows[0]).toMatchObject({ creator: null, updater: 1, tenant_id: 2002 })
  })

  test('多行导入逐行累加；中途一行非法则整批回滚', async () => {
    const { db, excel } = await harness()
    const titles = decode(await excel.importTemplate('loginLog')).headers
    const good = rowOf(titles, { 日志类型: '100', 登录结果: '0', 用户账号: 'a' })
    const second = rowOf(titles, { 日志类型: '101', 登录结果: '1', 用户账号: 'b' })
    const file = (rows: readonly (readonly string[])[]): Uint8Array =>
      writeWorkbook('m.xls', [{ name: '登录日志', titles, rows }])

    expect(await excel.import('loginLog', file([good, second]), false, admin())).toBe(2)
    // 第二行必填为空 → 400，第一行也不能留在库里（Kotlin 是整批一个 `transaction { }`）。
    // 两个必填列同时空时的连接符是 `", "`（Kotlin `joinToString()` 的默认值）——
    // JVM 只实测过单列（`操作内容`），多列这一条按同一函数推出。
    await expectValidationError(
      excel.import('loginLog', file([good, rowOf(titles, { 用户账号: 'c' })]), false, admin()),
      'Excel 第3行必填字段不能为空：日志类型, 登录结果',
    )
    const count = await db.connection().query<{ n: unknown }>(
      'SELECT COUNT(*) AS n FROM system_login_log',
    )
    expect(Number(count.rows[0]?.n)).toBe(2)
  })

  test('四张表都能导入（`apiErrorLog` 的 12 条必填是最长的一条）', async () => {
    const { db, excel } = await harness()
    const titles = decode(await excel.importTemplate('apiErrorLog')).headers
    const values = {
      应用名: 'wt',
      请求参数: '{}',
      异常发生时间: '2026-11-01 10:00:00',
      异常名: 'IllegalStateException',
      异常消息: '演示异常',
      异常根消息: '演示异常',
      异常栈轨迹: 'at Demo.handle(Demo.kt:42)',
      异常发生类名: 'java.lang.IllegalStateException',
      异常发生文件: 'Demo.kt',
      异常发生方法: 'handle',
      异常发生行号: '42',
      处理状态: '0',
    }
    expect(await excel.import(
      'apiErrorLog',
      writeWorkbook('e.xls', [{ name: '数据', titles, rows: [rowOf(titles, values)] }]),
      false,
      admin(),
    )).toBe(1)
    const rows = await db.connection().query<Record<string, unknown>>(
      'SELECT application_name, exception_time, process_status, tenant_id FROM infra_api_error_log',
    )
    expect(rows.rows[0]).toMatchObject({
      application_name: 'wt',
      exception_time: '2026-11-01 10:00:00',
      process_status: 0,
      tenant_id: 2002,
    })
  })
})

describe('导出的行与导入的行可往返（同一批列）', () => {
  test('导出里没有 `tenantId` 列，但导入仍然落上下文租户', async () => {
    const { db, excel } = await harness()
    await insertLoginLogs(db, [
      { id: 1000000011, logType: 100, result: 0, username: 'admin', tenantId: 2002, userId: 1 },
    ])
    const exported = decode(await excel.export('loginLog', {}, '2002'))
    // 回填成一份导入文件（导出原样导回）。
    const file = writeWorkbook('roundtrip.xls', [{
      name: '登录日志',
      titles: exported.headers,
      rows: exported.rows,
    }])
    expect(await excel.import('loginLog', file, false, admin())).toBe(1)
    const rows = await db.connection().query<Record<string, unknown>>(
      'SELECT tenant_id, log_type, username FROM system_login_log ORDER BY id DESC LIMIT 1',
    )
    expect(rows.rows[0]).toMatchObject({ tenant_id: 2002, log_type: 100, username: 'admin' })
  })
})
