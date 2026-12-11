import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ScadaAssetRepository, ScadaAssetService } from '../backend/index.ts'
import {
  insertAsset,
  insertDevice,
  insertState,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 点表**保存与校验**（`POST` / `PUT /variable-table|function-table`）的**真 sql.js 库**用例。
 *
 * 与 `asset-table-parse.test.ts` 分工：那一份钉纯函数（解析 / 计划 / 守卫的判定与文案），
 * 这一份钉**落库后果** —— 修订有没有推进、历史写了几行、归档是不是 `deleted=1`、
 * 守卫拒绝时库是不是一个字节都没变。纯函数全绿而这一份缺，`saveTable()` 里
 * 十三步的**次序**就没人守：把「守卫」挪到「写库」之后，纯函数用例一条都不会红。
 *
 * 五组判据，每组对应一个用户可见的后果：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 设备归属 | 位号绑到别的租户 / 已摘下的设备上，之后永远 BAD 而没有报错 |
 * | 修订与历史 | 「导出再导入」凭空多一版历史，所有画布收到假冲突 |
 * | 权限与乐观锁 | 普通查看者能整批改写租户资产；拿旧修订提交覆盖别人的改动 |
 * | 校验文案 | 点表报错指不到行号，用户面对 5000 行不知道改哪 |
 * | 引用守卫 | 悬空引用与环进库，运行期只能得到 BAD |
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
const ENGINEER = ['scada:engineering:access']
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[] = ENGINEER, tenantId: string = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

async function harness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  return { db: handle.db, assets: new ScadaAssetService(new ScadaAssetRepository(handle.db)) }
}

async function expectPlatformError(
  pending: Promise<unknown>,
  kind: string,
  message?: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: string }).kind).toBe(kind)
  if (message !== undefined) {
    expect((thrown as Error).message).toBe(message)
  }
}

/** 26 列的表头（与 `VARIABLE_TABLE_HEADER` 同一份列序）。 */
const HEADER = [
  '标识', '名称', '类型', '来源', '值/表达式', '设备', '点位', '有效秒数',
  '归档', '死区', '归档周期(秒)', '保留天数', '单位', '小数位', '量程下限', '量程上限', '说明',
  '低低限', '低限', '高限', '高高限', '告警等级', '换算系数', '换算偏移', '接口', '取值路径',
]

/** 一行变量（26 格，未给的补空串）。 */
function row(cells: Partial<Record<number, string>>): string {
  return HEADER.map((_, index) => cells[index] ?? '').join('\t')
}

function variableText(...rows: readonly string[]): string {
  return [HEADER.join('\t'), ...rows].join('\n')
}

/** 一份内部数值变量的行（最省字段的合法行）。 */
function internalRow(code: string, name = code, value = '1'): string {
  return row({ 0: code, 1: name, 2: 'number', 3: '内部', 4: value })
}

async function revisionOf(db: Db, tenantId: string = TENANT): Promise<number> {
  const result = await query<{ revision: number }>(
    db, 'SELECT revision FROM iot_scada_state WHERE tenant_id = ?', [tenantId],
  )
  return result.rows[0]?.revision ?? -1
}

async function changeCount(db: Db): Promise<number> {
  const result = await query<{ total: number }>(db, 'SELECT COUNT(*) AS total FROM iot_scada_asset_change')
  return result.rows[0]?.total ?? -1
}

/**
 * 全部变更历史（`code` / `action` / `revision`）。
 *
 * `revision` 显式转字符串：夹具把这一列声明成 `INTEGER`（真表是 `BIGINT`），
 * sql.js 交回 number，而断言要的是**写入时的十进制文本**（`"1"` 而不是 `1`）
 * —— 直接比会让「修订号写成数字」这件真事故在对拍里看不出来。
 */
async function changesOf(db: Db): Promise<readonly { code: unknown; action: unknown; revision: string }[]> {
  const result = await query<{ code: unknown; action: unknown; revision: unknown }>(
    db, 'SELECT code, action, revision FROM iot_scada_asset_change ORDER BY id',
  )
  return result.rows.map((row) => ({ ...row, revision: String(row.revision) }))
}

async function assetRowOf(db: Db, code: string): Promise<{ deleted: unknown; revision: unknown } | undefined> {
  const result = await query<{ deleted: unknown; revision: unknown }>(
    db, 'SELECT deleted, revision FROM iot_scada_asset WHERE code = ?', [code],
  )
  return result.rows[0]
}

describe('POST /variable-table：计划里的设备归属判据', () => {
  test('已装配且属于本租户的设备 → CREATE，计划带聚合修订', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 5 })
    await insertDevice(db, { id: 2002 })
    const plan = await assets.variableTablePlan(contextOf(VIEWER), {
      text: variableText(row({ 0: 'a1', 1: '氨氮', 2: 'number', 3: '设备', 5: '2002', 6: 'p1' })),
    })
    expect(plan.revision).toBe('5')
    expect([plan.creates, plan.updates, plan.unchanged, plan.invalid]).toEqual([1, 0, 0, 0])
    expect(plan.rows[0]!.action).toBe('CREATE')
    expect(plan.canSave).toBe(true)
  })

  test('平台级设备（`tenant_id` 为 NULL）所有租户都能引用', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 3003, tenantId: null })
    const plan = await assets.variableTablePlan(contextOf(VIEWER), {
      text: variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '3003', 6: 'p1' })),
    })
    expect(plan.issues).toEqual([])
    expect(plan.canSave).toBe(true)
  })

  test('别的租户的设备、已摘下的设备、不存在的设备 → 同一句「不属于当前租户或尚未装配」', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 4004, tenantId: OTHER_TENANT })
    await insertDevice(db, { id: 5005, archived: true })
    for (const deviceId of ['4004', '5005', '9999']) {
      const plan = await assets.variableTablePlan(contextOf(VIEWER), {
        text: variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: deviceId, 6: 'p1' })),
      })
      expect(plan.issues.map((issue) => [issue.line, issue.code, issue.message])).toEqual([
        [2, 'a1', '设备不属于当前租户或尚未装配'],
      ])
      // 判据不过的行是 INVALID：既不算 CREATE 也不算 UPDATE，`canSave` 为假。
      expect(plan.rows[0]!.action).toBe('INVALID')
      expect(plan.canSave).toBe(false)
    }
  })

  test('函数点表不查设备（不绑设备是它的语义，不是漏判）', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 4004, tenantId: OTHER_TENANT })
    const text = [['标识', '名称', '参数', '返回类型', '函数体', '参数类型'].join('\t'), 'f1\t函数\ta\tnumber\ta\t'].join('\n')
    const plan = await assets.functionTablePlan(contextOf(VIEWER), { text })
    expect(plan.issues).toEqual([])
    expect(plan.creates).toBe(1)
  })
})

describe('PUT /variable-table：落库后果', () => {
  test('新建两行：资产各一条、历史各一条，聚合修订只推进一次', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 5 })
    const state = await assets.saveVariableTable(contextOf(), {
      expectedRevision: '5',
      text: variableText(internalRow('a1', '氨氮'), internalRow('a2', '总磷')),
    })
    expect(state.revision).toBe('6')
    // 一次批量提交只推进一次聚合修订：推进两次会让「另一个人改了一版」变成两版。
    expect(await revisionOf(db)).toBe(6)
    expect(await changesOf(db)).toEqual([
      { code: 'a1', action: 'CREATE', revision: '1' },
      { code: 'a2', action: 'CREATE', revision: '1' },
    ])
    // 响应用新状态本身就是 `/state` 的形状：前端直接换掉本地目录。
    expect(state.assets.map((asset) => asset.code).sort()).toEqual(['a1', 'a2'])
  })

  test('未变化的行不落库、不记历史、不推进修订（导出再导入是空操作）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 7 })
    await insertAsset(db, {
      id: '681511170000001001', tenantId: TENANT, code: 'a1', name: 'a1',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 1 },
    })
    const state = await assets.saveVariableTable(contextOf(), {
      expectedRevision: '7',
      text: variableText(internalRow('a1', 'a1')),
    })
    expect(state.revision).toBe('7')
    expect(await revisionOf(db)).toBe(7)
    expect(await changeCount(db)).toBe(0)
    expect(await assetRowOf(db, 'a1')).toMatchObject({ deleted: 0, revision: 1 })
  })

  test('改内容的行 +1 版历史，修订号接在资产自己的修订上（不是聚合修订）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 2 })
    await insertAsset(db, {
      id: '681511170000001011', tenantId: TENANT, code: 'a1', name: 'a1',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 1 }, revision: 4,
    })
    await assets.saveVariableTable(contextOf(), {
      expectedRevision: '2',
      text: variableText(internalRow('a1', '新名字')),
    })
    expect(await changesOf(db)).toEqual([{ code: 'a1', action: 'UPDATE', revision: '5' }])
    expect(await assetRowOf(db, 'a1')).toMatchObject({ deleted: 0, revision: 5 })
  })

  test('`deleteMissing`：缺失的位号归档（`deleted=1`）并记一条 DELETE', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 1 })
    await insertAsset(db, {
      id: '681511170000001021', tenantId: TENANT, code: 'gone', name: 'gone',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 1 }, revision: 3,
    })
    await assets.saveVariableTable(contextOf(), {
      expectedRevision: '1',
      text: HEADER.join('\t'),
      deleteMissing: true,
    })
    expect(await assetRowOf(db, 'gone')).toMatchObject({ deleted: 1, revision: 4 })
    expect(await changesOf(db)).toEqual([{ code: 'gone', action: 'DELETE', revision: '4' }])
    // 归档也是变化：聚合修订要推进，运行态不能按旧配置再跑一轮。
    expect(await revisionOf(db)).toBe(2)
  })

  test('仍被画面引用的位号不删：整批拒绝，库一个字节都没变', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 1 })
    await insertAsset(db, {
      id: '681511170000001031', tenantId: TENANT, code: 'nh3n', name: '氨氮',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 1 },
    })
    await insertAsset(db, {
      id: '681511170000001032', tenantId: TENANT, code: 'screen_a', name: '画面甲',
      kind: 'SCREEN',
      content: {
        id: 'screen_a', name: '画面甲',
        scadaDrawing: { version: 1, width: 800, height: 600, nodes: [{ id: 'n1', binding: { variableId: '681511170000001031' } }] },
      },
    })
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), {
        expectedRevision: '1', text: HEADER.join('\t'), deleteMissing: true,
      }),
      'validation',
      '点表校验未通过：第 0 行 位号仍被引用，未列入删除：画面甲',
    )
    expect(await assetRowOf(db, 'nh3n')).toMatchObject({ deleted: 0, revision: 1 })
    expect(await changeCount(db)).toBe(0)
    expect(await revisionOf(db)).toBe(1)
  })
})

describe('PUT /variable-table：权限、乐观锁与文案', () => {
  test('没有工程权限 → 403「需要工程权限」，读侧的计划仍然放行', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(VIEWER), { expectedRevision: '0', text: variableText(internalRow('a1')) }),
      'authorization',
      '需要工程权限',
    )
    // 同一个查看者能看计划：否则「先预览再提交」对他变成盲提交。
    const plan = await assets.variableTablePlan(contextOf(VIEWER), { text: variableText(internalRow('a1')) })
    expect(plan.canSave).toBe(true)
  })

  test('没有租户上下文 → 403「资产需要明确的租户上下文」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(
        httpContext(principal({ userId: 7, tenantId: null, permissions: ENGINEER })),
        { expectedRevision: '0', text: variableText(internalRow('a1')) },
      ),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('修订对不上 → 409（拿旧修订整批覆盖会让别人的改动消失）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 9 })
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), { expectedRevision: '8', text: variableText(internalRow('a1')) }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    expect(await changeCount(db)).toBe(0)
  })

  test('一行有问题 → 400 带**原文行号**（注释与表头也算行）', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), {
        expectedRevision: '0',
        text: ['# 现场点名表', HEADER.join('\t'), internalRow('a1'), row({ 0: 'a2', 1: 'x', 2: 'float' })].join('\n'),
      }),
      'validation',
      '点表校验未通过：第 4 行 类型应为 number、string 或 boolean',
    )
  })

  test('多条问题只报前三条（5000 行的表不能回一份读不完的清单）', async () => {
    const { assets } = await harness()
    const failures = ['float', 'date', 'int', 'double'].map((type, index) => row({ 0: `a${index}`, 1: 'x', 2: type }))
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), { expectedRevision: '0', text: variableText(...failures) }),
      'validation',
      '点表校验未通过：第 2 行 类型应为 number、string 或 boolean；第 3 行 类型应为 number、string 或 boolean；第 4 行 类型应为 number、string 或 boolean',
    )
  })

  test('空表 + 删除缺失 + 本租户本来没有位号 → 「点表没有可保存的变量」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), { expectedRevision: '0', text: HEADER.join('\t'), deleteMissing: true }),
      'validation',
      '点表没有可保存的变量',
    )
  })

  test('只有注释（没有表头）→ 解析层就拒绝「点表没有可识别的变量行」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), { expectedRevision: '0', text: '# 只有一行注释' }),
      'validation',
      '点表没有可识别的变量行',
    )
  })

  test('函数表的空提交报自己那一句（不是复用变量表的文案）', async () => {
    const { assets } = await harness()
    const header = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型'].join('\t')
    await expectPlatformError(
      assets.saveFunctionTable(contextOf(), { expectedRevision: '0', text: header, deleteMissing: true }),
      'validation',
      '点表没有可保存的函数',
    )
  })
})

describe('PUT /variable-table：引用完整性守卫', () => {
  test('新引入的悬空引用整批拒绝，库不变', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), {
        expectedRevision: '0',
        text: variableText(row({ 0: 'a1', 1: '氨氮', 2: 'number', 3: '计算', 4: 'nope * 1' })),
      }),
      'validation',
      '画面引用校验未通过：氨氮（a1）变量不存在：nope',
    )
    expect(await changeCount(db)).toBe(0)
    expect(await assetRowOf(db, 'a1')).toBeUndefined()
  })

  test('同一次导入里互相引用成环 → 拒绝，并给出环的路径', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveVariableTable(contextOf(), {
        expectedRevision: '0',
        text: variableText(
          row({ 0: 'a1', 1: 'a1', 2: 'number', 3: '计算', 4: 'b1 * 1' }),
          row({ 0: 'b1', 1: 'b1', 2: 'number', 3: '计算', 4: 'a1 * 1' }),
        ),
      }),
      'validation',
      // 环的写法与 Kotlin 一致：只列环上的节点，不把起点重复一次。
      '画面引用校验未通过：存在循环依赖：a1 → b1',
    )
    expect(await changeCount(db)).toBe(0)
  })

  test('本租户既有的无关脏数据不阻断本次写入（`scope` 只罩本次的标识）', async () => {
    const { db, assets } = await harness()
    // 一张旧画面指向一个已被删掉的位号：它不是本次写入，不该让「新增一个位号」失败。
    await insertAsset(db, {
      id: '681511170000001041', tenantId: TENANT, code: 'old_screen', name: '旧画面',
      kind: 'SCREEN',
      content: {
        id: 'old_screen', name: '旧画面',
        scadaDrawing: { version: 1, width: 800, height: 600, nodes: [{ id: 'n1', binding: { variableId: '404' } }] },
      },
    })
    const state = await assets.saveVariableTable(contextOf(), {
      expectedRevision: '0', text: variableText(internalRow('a1')),
    })
    expect(state.assets.map((asset) => asset.code).sort()).toEqual(['a1', 'old_screen'])
  })

  test('函数表同一道守卫：引用了不存在的函数同样整批拒绝', async () => {
    const { db, assets } = await harness()
    const header = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型'].join('\t')
    await expectPlatformError(
      assets.saveFunctionTable(contextOf(), {
        expectedRevision: '0',
        text: [header, 'f1\tf1\t\t\tnope()\t'].join('\n'),
      }),
      'validation',
      '画面引用校验未通过：f1（f1）函数不存在：nope',
    )
    expect(await changeCount(db)).toBe(0)
  })
})
