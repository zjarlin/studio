import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  alarmConfig,
  archiveConfig,
  engineering,
  escapeCell,
  exportFunctionTable,
  exportVariableTable,
  tableNumber,
  VARIABLE_TABLE_HEADER,
} from '../backend/asset-table.ts'
import type { ScadaAssetView } from '../shared/index.ts'

/**
 * 点表导出里**只在写侧才跑得到**的那几条纯函数。
 *
 * 为什么不塞进 `asset-service.test.ts`：那一份是「真 sql.js」用例集（每个
 * `describe` 都要先开库）。而这一份的失败信息要精确到「哪一列的哪一种默认值」——
 * 混进去会让每条断言都先付一次建表成本，而它们错起来的样子又很具体。
 *
 * 三组判据：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 列序与表头 | 导出的文件在导入侧被读错列 |
 * | 三处「空值写什么」 | 用户调过的有效秒数/来源静默退回默认值 |
 * | 换行拒绝 | 一行一条记录的格式前提被静默破坏 |
 */

function asset(
  code: string,
  kind: string,
  content: Record<string, unknown>,
  name = code,
): ScadaAssetView {
  return { id: `id-${code}`, code, name, kind, revision: '1', content }
}

async function failureOf(run: () => unknown): Promise<{ kind: string; message: string }> {
  const caught = (() => {
    try {
      run()
      return null
    } catch (error) {
      return error
    }
  })()
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind as string, message: caught.message }
}

describe('escapeCell / tableNumber：两个共用写法', () => {
  test('含分隔符或双引号才加引号；内部双引号写成两个', () => {
    expect(escapeCell('plain', '\t')).toBe('plain')
    expect(escapeCell('a\tb', '\t')).toBe('"a\tb"')
    expect(escapeCell('say "hi"', '\t')).toBe('"say ""hi"""')
    // 逗号在 TSV 里**不是**分隔符：不该被包起来（导入侧按 `\t` 切）。
    expect(escapeCell('a,b', '\t')).toBe('a,b')
  })

  test('表头分隔符出现时包引号（「归档周期(秒)」不含 `\\t`，所以不包）', () => {
    expect(VARIABLE_TABLE_HEADER.map((cell) => escapeCell(cell, '\t')))
      .toEqual([...VARIABLE_TABLE_HEADER])
  })

  test('整数不带小数点；`1e15` 起退回浮点原样输出', () => {
    expect(tableNumber(1)).toBe('1')
    expect(tableNumber(1.0)).toBe('1')
    expect(tableNumber(-3)).toBe('-3')
    expect(tableNumber(0.5)).toBe('0.5')
    expect(tableNumber(1.25)).toBe('1.25')
    // `abs(value) < 1e15` 那一条：恰好 1e15 走 `toString()`。
    expect(tableNumber(1e15)).toBe('1000000000000000')
    expect(tableNumber(1e16)).toBe('10000000000000000')
    // 非有限值落到 `String(value)`（Kotlin 同样走 `toString()`）。
    expect(tableNumber(Number.POSITIVE_INFINITY)).toBe('Infinity')
  })
})

describe('archiveConfig：越界给 0，不是夹到边界', () => {
  test('缺 `history` 时归档默认**开**、无死区、不限制周期与保留', () => {
    expect(archiveConfig({})).toEqual({ enabled: true, deadband: 0, intervalMillis: 0, retentionDays: 0, gated: false })
    // `history` 不是对象也当缺：`as? Map<*, *>` 给 null。
    expect(archiveConfig({ history: 'x' })).toEqual({
      enabled: true, deadband: 0, intervalMillis: 0, retentionDays: 0, gated: false,
    })
  })

  test('周期越界（0 / 86401）给 0（不是夹到 1 / 86400）', () => {
    expect(archiveConfig({ history: { intervalSeconds: 0 } }).intervalMillis).toBe(0)
    expect(archiveConfig({ history: { intervalSeconds: 86_401 } }).intervalMillis).toBe(0)
    expect(archiveConfig({ history: { intervalSeconds: 1 } }).intervalMillis).toBe(1000)
    expect(archiveConfig({ history: { intervalSeconds: 86_400 } }).intervalMillis).toBe(86_400_000)
  })

  test('保留天数越界（0 / 3651）给 0；边界值保留', () => {
    expect(archiveConfig({ history: { retentionDays: 0 } }).retentionDays).toBe(0)
    expect(archiveConfig({ history: { retentionDays: 3651 } }).retentionDays).toBe(0)
    expect(archiveConfig({ history: { retentionDays: 1 } }).retentionDays).toBe(1)
    expect(archiveConfig({ history: { retentionDays: 3650 } }).retentionDays).toBe(3650)
  })

  test('负死区与 NaN 死区都归 0；正死区保留', () => {
    expect(archiveConfig({ history: { deadband: -1 } }).deadband).toBe(0)
    expect(archiveConfig({ history: { deadband: Number.NaN } }).deadband).toBe(0)
    expect(archiveConfig({ history: { deadband: 0.5 } }).deadband).toBe(0.5)
  })
})

describe('engineering：默认换算与未配置等价', () => {
  test('缺 `engineering` 整块 → 七个字段全 null', () => {
    expect(engineering({})).toEqual({
      description: null, unit: null, decimals: null, rangeMin: null, rangeMax: null, scale: null, offset: null,
      empty: true,
    })
  })

  test('`scale: 1` 与 `offset: 0` 归成 null（写默认值等于没写）', () => {
    // 不归一会让「界面上没填换算、JSON 里被写了 1/0」的位号导出后带上 1 与 0，
    // 再导入就成了「显式配置过的换算」——`effectiveContent()` 会把同一份配置判成两份。
    expect(engineering({ engineering: { scale: 1, offset: 0 } }).scale).toBeNull()
    expect(engineering({ engineering: { scale: 1, offset: 0 } }).offset).toBeNull()
    expect(engineering({ engineering: { scale: 2, offset: 5 } }).scale).toBe(2)
    expect(engineering({ engineering: { scale: 2, offset: 5 } }).offset).toBe(5)
  })

  test('空串的 `unit` / `description` 当未配置（`isNotBlank()`）', () => {
    const block = engineering({ engineering: { unit: '', description: '   ' } })
    expect(block.unit).toBeNull()
    expect(block.description).toBeNull()
    expect(engineering({ engineering: { unit: 'mg/L', description: '氨氮' } }).unit).toBe('mg/L')
  })

  test('`decimals` 截断成整数（Kotlin `toInt()`）', () => {
    expect(engineering({ engineering: { decimals: 2.9 } }).decimals).toBe(2)
    expect(engineering({ engineering: { decimals: -1.9 } }).decimals).toBe(-1)
    expect(engineering({ engineering: { decimals: '2' } }).decimals).toBeNull()
  })
})

describe('alarmConfig：拼错的等级当未配置', () => {
  test('缺 `alarm` 整块 → 四个限与等级全 null、死区 0', () => {
    expect(alarmConfig({})).toEqual({
      level: null, hihi: null, hi: null, lo: null, lolo: null, deadband: 0, configured: false,
    })
  })

  test('只认 WARN / ALARM / CRITICAL；别的字符串当未配置（不是原样带出）', () => {
    // 一个拼错的等级如果被导出再导入，会变成一条永远不触发的告警规则。
    expect(alarmConfig({ alarm: { level: 'WARN' } }).level).toBe('WARN')
    expect(alarmConfig({ alarm: { level: 'ALARM' } }).level).toBe('ALARM')
    expect(alarmConfig({ alarm: { level: 'CRITICAL' } }).level).toBe('CRITICAL')
    expect(alarmConfig({ alarm: { level: 'warn' } }).level).toBeNull()
    expect(alarmConfig({ alarm: { level: 'INFO' } }).level).toBeNull()
  })

  test('负死区夹到 0（`coerceAtLeast(0.0)`）', () => {
    expect(alarmConfig({ alarm: { deadband: -5 } }).deadband).toBe(0)
    expect(alarmConfig({ alarm: { deadband: 2 } }).deadband).toBe(2)
  })
})

describe('exportVariableTable：26 列与三处空值', () => {
  test('表头是 26 列且与 `VARIABLE_TABLE_HEADER` 逐字一致', () => {
    const lines = exportVariableTable([]).split('\n')
    expect(lines[0]).toBe(VARIABLE_TABLE_HEADER.join('\t'))
    expect(VARIABLE_TABLE_HEADER).toHaveLength(26)
    // 末尾一个换行（`joinToString("\n") + "\n"`）：空表也是「表头 + 一个换行」。
    expect(lines).toEqual([VARIABLE_TABLE_HEADER.join('\t'), ''])
  })

  test('按 `code` 升序（不是 name，也不是目录顺序）', () => {
    const text = exportVariableTable([
      asset('zeta', 'VARIABLE', { type: 'number' }, 'aaa'),
      asset('alpha', 'VARIABLE', { type: 'number' }, 'zzz'),
    ])
    const rows = text.trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0])
    expect(rows).toEqual(['alpha', 'zeta'])
  })

  test('只导出 `kind=VARIABLE`：函数、图元、画面都不出现', () => {
    const text = exportVariableTable([
      asset('v1', 'VARIABLE', {}),
      asset('f1', 'FUNCTION', {}),
      asset('s1', 'SYMBOL', {}),
      asset('p1', 'SCREEN', {}),
    ])
    const codes = text.trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0])
    expect(codes).toEqual(['v1'])
  })

  test('`source` 缺键写 `INTERNAL`；`DEVICE`/`API` 的「值」写空', () => {
    const defaulted = exportVariableTable([asset('v1', 'VARIABLE', { value: '42' })])
    const cells = defaulted.trimEnd().split('\n')[1]!.split('\t')
    expect(cells[3]).toBe('INTERNAL')
    expect(cells[4]).toBe('42')

    const device = exportVariableTable([asset('v2', 'VARIABLE', { source: 'DEVICE', value: '42' })])
    const deviceCells = device.trimEnd().split('\n')[1]!.split('\t')
    // 外部实时量：写进去再导入会变成常量。
    expect(deviceCells[4]).toBe('')
  })

  test('`EXPRESSION` 的「值」取 `expression` 字段', () => {
    const text = exportVariableTable([
      asset('v1', 'VARIABLE', { source: 'EXPRESSION', expression: 'a + b', value: 'ignored' }),
    ])
    const cells = text.trimEnd().split('\n')[1]!.split('\t')
    expect(cells[4]).toBe('a + b')
  })

  test('`maxAgeMillis` 缺键且来源是 DEVICE/API → 写 `30`（导入的默认值）', () => {
    // 不写回去，用户调过的 5 秒会静默变回 30 秒。
    const device = exportVariableTable([asset('v1', 'VARIABLE', { source: 'DEVICE' })])
    expect(device.trimEnd().split('\n')[1]!.split('\t')[7]).toBe('30')
    const api = exportVariableTable([asset('v2', 'VARIABLE', { source: 'API' })])
    expect(api.trimEnd().split('\n')[1]!.split('\t')[7]).toBe('30')
    // 内部变量没有默认值：写空。
    const internal = exportVariableTable([asset('v3', 'VARIABLE', {})])
    expect(internal.trimEnd().split('\n')[1]!.split('\t')[7]).toBe('')
  })

  test('`maxAgeMillis` 给了就换算成整秒（截断，不是四舍五入）', () => {
    const text = exportVariableTable([asset('v1', 'VARIABLE', { source: 'DEVICE', maxAgeMillis: 5500 })])
    // 5500 / 1000 = 5.5 → 5（`toLong()` 截断）。
    expect(text.trimEnd().split('\n')[1]!.split('\t')[7]).toBe('5')
  })

  test('含换行直接拒绝，文案带标识与「请在变量编辑器中处理」', async () => {
    // 一行一条记录是点表的格式前提；静默改写会让「导入回来变了内容」不可见。
    expect(await failureOf(() => exportVariableTable([
      asset('bad', 'VARIABLE', { value: 'line1\nline2' }),
    ]))).toEqual({
      kind: 'validation',
      message: '变量 bad 的文本含换行，无法导出为点表，请在变量编辑器中处理',
    })
  })

  test('含制表符的单元格被引号包起来（不会把一行切成两列）', () => {
    const text = exportVariableTable([asset('v1', 'VARIABLE', { value: 'a\tb' })])
    // 引号包起来之后，`split('\t')` 会切到引号内部 —— 这正是「原样导入」能还原的前提，
    // 而导入侧的 `splitRow()` 会识别引号。
    expect(text).toContain('"a\tb"')
  })
})

describe('exportFunctionTable：六列与函数体换行', () => {
  test('表头六列；参数与参数类型用 `, ` 连接', () => {
    const text = exportFunctionTable([
      asset('f1', 'FUNCTION', {
        params: ['a', 'b'],
        returns: 'number',
        body: 'return a + b',
        paramTypes: { a: 'number', b: 'number' },
      }),
    ])
    const lines = text.trimEnd().split('\n')
    expect(lines[0]).toBe('标识\t名称\t参数\t返回类型\t函数体\t参数类型')
    expect(lines[1]).toBe('f1\tf1\ta, b\tnumber\treturn a + b\ta:number, b:number')
  })

  test('缺 `params` / `paramTypes` 写空（不是 `undefined`）', () => {
    const text = exportFunctionTable([asset('f1', 'FUNCTION', { body: 'return 1' })])
    // **不要 `trimEnd()`**：末尾那一列是空串，行尾的 `\t` 会被裁掉，
    // 于是 `cells[5]` 变成 `undefined` 而断言看起来像「实现没写空」。
    const cells = text.split('\n')[1]!.split('\t')
    expect(cells[2]).toBe('')
    expect(cells[5]).toBe('')
  })

  test('函数体含换行直接拒绝', async () => {
    expect(await failureOf(() => exportFunctionTable([
      asset('bad', 'FUNCTION', { body: 'return 1\nreturn 2' }),
    ]))).toEqual({
      kind: 'validation',
      message: '函数 bad 的函数体含换行，无法导出为点表，请在函数编辑器中处理',
    })
  })

  test('只导出 `kind=FUNCTION`', () => {
    const text = exportFunctionTable([
      asset('f1', 'FUNCTION', {}),
      asset('v1', 'VARIABLE', {}),
    ])
    const codes = text.trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0])
    expect(codes).toEqual(['f1'])
  })
})
