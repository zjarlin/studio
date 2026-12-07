import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  isComment,
  isTableHeader,
  sameContentValue,
  splitRow,
  tableLines,
} from '../backend/asset-table.ts'
import { parseFunctionTable, planFunctionTable } from '../backend/asset-function-table.ts'
import { fallbackCycles, requireIntact, violations } from '../backend/asset-guard.ts'
import { parseVariableTable, planVariableTable } from '../backend/asset-variable-table.ts'
import type { ScadaAssetView } from '../shared/index.ts'

/**
 * 点表**读入**那半边（解析 + 计划）与引用完整性守卫的纯函数用例。
 *
 * 与 `asset-table.test.ts`（导出那一半）成对：那一条钉「写出的字节」，这一条钉
 * 「读进来的判定」。两组都故意不碰库 —— 点表解析的失败信息要精确到「哪一格、
 * 哪句话」，混进真库用例会让每条断言先付一次建表成本。
 *
 * 这里守的四组：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 切行/切列 | `\r\n` 与 `""` 转义被读错 → 每一格都差一个字符 |
 * | 逐行解析 | 一个类型写错的位号静默进库，采样时才 BAD |
 * | 计划 | 「导出再导入」把 1000 个位号全判成 `UPDATE`，凭空多 1000 版历史 |
 * | 守卫 | 悬空引用/环进库，运行期只能得到 BAD |
 */

const HEADER = [
  '标识', '名称', '类型', '来源', '值/表达式', '设备', '点位', '有效秒数',
  '归档', '死区', '归档周期(秒)', '保留天数', '单位', '小数位', '量程下限', '量程上限', '说明',
  '低低限', '低限', '高限', '高高限', '告警等级', '换算系数', '换算偏移', '接口', '取值路径',
]

/** 一行变量（26 格），未给的格补空串。 */
function row(cells: Partial<Record<number, string>>): string {
  return HEADER.map((_, index) => cells[index] ?? '').join('\t')
}

function variableText(...rows: readonly string[]): string {
  return [HEADER.join('\t'), ...rows].join('\n')
}

function asset(
  code: string,
  kind: string,
  content: Record<string, unknown>,
  name = code,
  id = `id-${code}`,
): ScadaAssetView {
  return { id, code, name, kind, revision: '1', content }
}

function failureOf(run: () => unknown): { kind: string; message: string } {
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
  return { kind: caught.kind as string, message: (caught as Error).message }
}

describe('tableLines：三条整体判据与换行归一', () => {
  test('空表与纯空白都是「点表内容为空」', () => {
    expect(failureOf(() => tableLines('  \n\t\n')).message).toBe('点表内容为空')
  })

  test('超过 256 KiB 判「不得超过 256 KiB」（按 UTF-8 字节，不是字符数）', () => {
    // 中文一个字 3 字节：9 万个字已经越过 256 KiB，而字符数只有 9 万。
    const huge = `# ${'氨'.repeat(90_000)}`
    expect(failureOf(() => tableLines(huge)).message).toBe('点表内容不得超过 256 KiB')
  })

  test('超过 5000 条非注释行判「一次最多维护 5000 条记录」', () => {
    const lines = Array.from({ length: 5001 }, (_, index) => `a${index}\ta1`)
    expect(failureOf(() => tableLines(lines.join('\n'))).message).toBe('点表一次最多维护 5000 条记录')
  })

  test('注释行不计数：5000 条数据 + 200 条注释仍然通过', () => {
    const data = Array.from({ length: 5000 }, (_, index) => `a${index}\ta1`)
    const comments = Array.from({ length: 200 }, () => '# 注释')
    expect(tableLines([...comments, ...data].join('\n'))).toHaveLength(5200)
  })

  test('`\\r\\n` 与裸 `\\r` 都归成 `\\n`（否则每格末尾多一个 `\\r`）', () => {
    expect(tableLines('a,b\r\nc,d\re,f')).toEqual(['a,b', 'c,d', 'e,f'])
  })

  test('空行、`#`、`//` 都是注释；前后空白不影响判定', () => {
    expect(isComment('')).toBe(true)
    expect(isComment('   ')).toBe(true)
    expect(isComment('  # x')).toBe(true)
    expect(isComment('// x')).toBe(true)
    expect(isComment('a,b')).toBe(false)
  })
})

describe('splitRow：引号只在一格的开头生效', () => {
  test('普通行按分隔符切', () => {
    expect(splitRow('a,b,c', ',')).toEqual(['a', 'b', 'c'])
    expect(splitRow('a\tb\tc', '\t')).toEqual(['a', 'b', 'c'])
  })

  test('包裹段里的 `""` 是一个字面双引号（`escapeCell` 的反函数）', () => {
    expect(splitRow('"say ""hi""",b', ',')).toEqual(['say "hi"', 'b'])
  })

  test('单元格中间的引号是普通字符（不吞掉）', () => {
    // 粘贴自 Excel 的函数体常用 `"`：当成引号会静默改写用户内容。
    expect(splitRow('a"b,c', ',')).toEqual(['a"b', 'c'])
  })

  test('包裹段里的分隔符不切（含制表符的文本不会被切成两列）', () => {
    expect(splitRow('"a,b",c', ',')).toEqual(['a,b', 'c'])
  })

  test('末尾空列保留（`a,` 是两格：`a` 与空串）', () => {
    expect(splitRow('a,', ',')).toEqual(['a', ''])
  })
})

describe('isTableHeader：首列 + 五个别名', () => {
  test('五个别名都认得，大小写不敏感', () => {
    for (const alias of ['标识', '变量标识', '函数标识', 'code', 'CODE']) {
      expect(isTableHeader([alias, '名称'])).toBe(true)
    }
  })

  test('只在**第一列**认：名称恰好叫「标识」的行是真数据，不是表头', () => {
    expect(isTableHeader(['a1', '标识'])).toBe(false)
  })
})

describe('sameContentValue：数值按整数形态比', () => {
  test('`1` 与 `1.0` 相同（JSON 往返的两种形态）', () => {
    expect(sameContentValue(1, 1)).toBe(true)
    expect(sameContentValue(1, 1.0000001)).toBe(false)
  })

  test('嵌套对象递归比，键集合必须相等', () => {
    expect(sameContentValue({ a: { b: 1 } }, { a: { b: 1 } })).toBe(true)
    expect(sameContentValue({ a: { b: 1 } }, { a: { b: 1, c: 2 } })).toBe(false)
    expect(sameContentValue({ a: 1 }, { b: 1 })).toBe(false)
  })

  test('数组按位结构比（Kotlin `List.equals()` 的对应物）', () => {
    // 少了这一支，函数的 `params: ['a']` 每次读入都是新数组，导出再导入会把
    // 每个函数都判成 UPDATE。
    expect(sameContentValue(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameContentValue(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameContentValue(['a'], ['a', 'b'])).toBe(false)
    expect(sameContentValue(['a'], { 0: 'a' })).toBe(false)
  })
})

describe('parseVariableTable：四种来源的必填判据', () => {
  test('表头被跳过，行号是**原文**行号（含注释与表头）', () => {
    const text = ['# 现场点名表', HEADER.join('\t'), row({ 0: 'a1', 1: '氨氮', 4: '1' })].join('\n')
    const parsed = parseVariableTable(text)
    expect(parsed.rows.map((item) => [item.code, item.line])).toEqual([['a1', 3]])
  })

  test('内部变量：值必须与声明类型一致（空串对 string 合法）', () => {
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '内部', 4: '12' }))).rows[0]!.content)
      .toEqual({ type: 'number', source: 'INTERNAL', value: 12 })
    // 整数形态落成整数，不产生 `12.0`
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: '数值', 4: '12.5' }))).rows[0]!.content.value)
      .toBe(12.5)
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'string', 4: '' }))).rows[0]!.content.value)
      .toBe('')
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'boolean', 4: '是' }))).rows[0]!.content.value)
      .toBe(true)
    // 值写得不像数字：解析阶段就报「与声明类型一致」这一句。
    // 逐行问题走 `list`（一行一条，不抛），只有整表没有可识别行时才抛。
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 4: 'abc',
    }))).list.map((issue) => [issue.line, issue.message])).toEqual([
      [2, '内部变量的值需与声明类型一致'],
    ])
  })

  test('设备变量：设备与点位缺一不可；有效秒数默认 30、越界报错', () => {
    const ok = parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002', 6: 'p1',
    }))).rows[0]!.content
    expect(ok).toMatchObject({ source: 'DEVICE', deviceId: '2002', key: 'p1', maxAgeMillis: 30_000 })
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002', 6: 'p1', 7: '5',
    }))).rows[0]!.content.maxAgeMillis).toBe(5000)
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002',
    }))).list.map((issue) => issue.message)).toEqual(['设备变量需同时填写设备标识与点位标识'])
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002', 6: 'p1', 7: '0',
    }))).list.map((issue) => issue.message)).toEqual(['有效秒数应为 1 至 3600 的整数'])
  })

  test('计算变量必须有表达式；接口变量必须有接口与取值路径', () => {
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '计算' })))
      .list.map((issue) => issue.message)).toEqual(['计算变量需填写表达式'])
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '计算', 4: 'a2 * 2' })))
      .rows[0]!.content).toMatchObject({ source: 'EXPRESSION', expression: 'a2 * 2' })
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 3: '接口' })))
      .list.map((issue) => issue.message)).toEqual(['接口变量需同时填写接口标识与取值路径'])
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '接口', 24: 'weather', 25: '[0].temp',
    }))).rows[0]!.content).toMatchObject({ api: 'weather', path: '[0].temp', maxAgeMillis: 30_000 })
  })

  test('列数超过两倍上限（52）直接判「列数超出点表格式」', () => {
    const cells = Array.from({ length: 53 }, () => '1').join('\t')
    expect(parseVariableTable(variableText(cells)).list.map((issue) => issue.message))
      .toEqual(['列数超出点表格式，最多 26 列'])
  })

  test('归档四列：缺列与留空都按「归档开」；开关写错报「应为 是 或 否」', () => {
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 4: '1' })))
      .rows[0]!.content.history).toBeUndefined()
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 4: '1', 8: '否' })))
      .rows[0]!.content.history).toEqual({ enabled: false })
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 4: '1', 9: '0.5', 10: '10', 11: '7',
    }))).rows[0]!.content.history).toEqual({
      enabled: true, deadband: 0.5, intervalSeconds: 10, retentionDays: 7,
    })
    expect(parseVariableTable(variableText(row({ 0: 'a1', 1: 'x', 2: 'number', 4: '1', 8: '也许' })))
      .list.map((issue) => issue.message)).toEqual(['归档开关应为 是 或 否'])
  })

  test('工程属性与告警列：空列不写入，写了就成块', () => {
    const content = parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 4: '5',
      12: 'mg/L', 13: '2', 14: '0', 15: '10', 16: '进水氨氮',
      17: '0', 18: '2', 19: '8', 20: '10', 21: 'warn',
    }))).rows[0]!.content
    expect(content.engineering).toEqual({
      description: '进水氨氮', unit: 'mg/L', decimals: 2, rangeMin: 0, rangeMax: 10,
    })
    // 等级大写化，限值保持整数形态
    expect(content.alarm).toEqual({ level: 'WARN', lolo: 0, lo: 2, hi: 8, hihi: 10 })
  })

  test('换算系数写 1 与留空等价（`engineering` 块里不出现 scale）', () => {
    const content = parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002', 6: 'p1', 22: '1', 23: '0',
    }))).rows[0]!.content
    expect(content.engineering).toBeUndefined()
    expect(parseVariableTable(variableText(row({
      0: 'a1', 1: 'x', 2: 'number', 3: '设备', 5: '2002', 6: 'p1', 22: '2',
    }))).rows[0]!.content.engineering).toEqual({ scale: 2 })
  })

  test('一行有问题只报那一条（不是把所有问题刷一遍）', () => {
    const parsed = parseVariableTable(variableText(
      row({ 0: '', 1: 'x' }),
      row({ 0: 'b1', 1: '' }),
      row({ 0: 'c1', 1: 'x', 2: 'float' }),
    ))
    expect(parsed.list.map((issue) => [issue.line, issue.message])).toEqual([
      [2, '缺少变量标识'],
      [3, '缺少变量名称'],
      [4, '类型应为 number、string 或 boolean'],
    ])
    expect(parsed.rows).toEqual([])
  })

  test('只有表头与注释 → 「点表没有可识别的变量行」；`allowEmpty` 时放行', () => {
    const text = ['# 空表', HEADER.join('\t')].join('\n')
    expect(failureOf(() => parseVariableTable(text)).message).toBe('点表没有可识别的变量行')
    expect(parseVariableTable(text, true).rows).toEqual([])
  })

  test('标识非法（带空格）报定义校验那一句，而不是「缺少变量标识」', () => {
    expect(parseVariableTable(variableText(row({ 0: 'a 1', 1: 'x', 2: 'number', 4: '1' })))
      .list.map((issue) => issue.message))
      .toEqual(['资产标识需使用字母、数字和下划线，且不能使用保留名称'])
  })
})

describe('parseFunctionTable：六列与参数类型', () => {
  const header = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型']

  test('返回类型留空按 number；参数按逗号切并丢掉空段', () => {
    const text = [header.join('\t'), 'f1\t函数\ta, ,b\t\t a + b \t'].join('\n')
    expect(parseFunctionTable(text).rows[0]!.content).toEqual({
      params: ['a', 'b'], body: 'a + b', returns: 'number',
    })
  })

  test('参数类型列：`x:number` 成块，重复键与非法类型各有文案', () => {
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t1\ta:string'].join('\n'))
      .rows[0]!.content.paramTypes).toEqual({ a: 'string' })
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t1\ta:Date'].join('\n'))
      .list.map((issue) => issue.message)).toEqual(['函数参数类型只支持 number、string 或 boolean'])
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t1\ta:number,a:number'].join('\n'))
      .list.map((issue) => issue.message)).toEqual(['参数类型在点表中重复：a'])
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t1\ta'].join('\n'))
      .list.map((issue) => issue.message)).toEqual(['参数类型应写成 参数:类型'])
  })

  test('函数体为空直接拒绝（多行函数体请在函数编辑器里维护）', () => {
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t'].join('\n'))
      .list.map((issue) => issue.message)).toEqual(['函数体不能为空'])
  })

  test('参数类型声明的键必须落在同名参数上（由内容校验兜住）', () => {
    expect(parseFunctionTable([header.join('\t'), 'f1\t函数\ta\t\t1\tb:number'].join('\n'))
      .list.map((issue) => issue.message)).toEqual(['参数类型 b 没有同名参数'])
  })
})

describe('planVariableTable：四档动作与三处判据', () => {
  const text = variableText(
    row({ 0: 'nh3n', 1: '氨氮', 2: 'number', 3: '设备', 5: '2002', 6: 'k1', 7: '5' }),
    row({ 0: 'flow', 1: '流量', 2: 'number', 4: '12' }),
    row({ 0: 'newone', 1: '新位号', 2: 'number', 4: '1' }),
  )
  const existing = [
    asset('nh3n', 'VARIABLE', {
      type: 'number', source: 'DEVICE', deviceId: '2002', key: 'k1', maxAgeMillis: 5000,
    }, '氨氮'),
    asset('flow', 'VARIABLE', { type: 'number', source: 'INTERNAL', value: 12 }, '流量'),
  ]

  test('未改动的行判 UNCHANGED（导出再导入不该产生新历史）', () => {
    const plan = planVariableTable(text, existing, new Set(['2002']), '7')
    expect(plan.rows.map((item) => [item.code, item.action])).toEqual([
      ['nh3n', 'UNCHANGED'], ['flow', 'UNCHANGED'], ['newone', 'CREATE'],
    ])
    expect([plan.creates, plan.updates, plan.unchanged, plan.deleted, plan.invalid])
      .toEqual([1, 0, 2, 0, 0])
    expect(plan.revision).toBe('7')
    expect(plan.canSave).toBe(true)
  })

  test('改名或改内容判 UPDATE', () => {
    const changed = variableText(
      row({ 0: 'nh3n', 1: '氨氮2', 2: 'number', 3: '设备', 5: '2002', 6: 'k1', 7: '5' }),
      row({ 0: 'flow', 1: '流量', 2: 'number', 4: '13' }),
    )
    expect(planVariableTable(changed, existing, new Set(['2002']), '7').rows.map((item) => item.action))
      .toEqual(['UPDATE', 'UPDATE'])
  })

  test('点表里自己重复 → 「标识在点表中重复」（先于重名与归属）', () => {
    const duplicated = variableText(
      row({ 0: 'a1', 1: 'x', 2: 'number', 4: '1' }),
      row({ 0: 'a1', 1: 'y', 2: 'number', 4: '2' }),
    )
    const plan = planVariableTable(duplicated, [], new Set(), '0')
    expect(plan.issues.map((issue) => [issue.line, issue.message])).toEqual([
      [3, '标识在点表中重复'],
    ])
    expect(plan.rows.map((item) => item.action)).toEqual(['CREATE', 'INVALID'])
    expect(plan.canSave).toBe(false)
  })

  test('与函数/大屏重名 → 「标识与当前租户的函数或大屏重名」；画面不参与', () => {
    const clash = variableText(row({ 0: 'f1', 1: 'x', 2: 'number', 4: '1' }))
    const withFunction = [asset('f1', 'FUNCTION', { params: [], body: '1', returns: 'number' })]
    expect(planVariableTable(clash, withFunction, new Set(), '0').issues.map((issue) => issue.message))
      .toEqual(['标识与当前租户的函数或大屏重名'])
    const withScreen = [asset('f1', 'SCREEN', {})]
    expect(planVariableTable(clash, withScreen, new Set(), '0').rows[0]!.action).toBe('CREATE')
  })

  test('设备不属于当前租户 → 「设备不属于当前租户或尚未装配」', () => {
    const plan = planVariableTable(text, existing, new Set(['9999']), '0')
    expect(plan.issues.map((issue) => [issue.code, issue.message]))
      .toEqual([['nh3n', '设备不属于当前租户或尚未装配']])
  })

  test('容量按「变量 + 函数」合计判 1000 条', () => {
    const many = Array.from({ length: 999 }, (_, index) => asset(`v${index}`, 'VARIABLE', { type: 'number' }))
    const plan = planVariableTable(
      variableText(row({ 0: 'n1', 1: 'x', 2: 'number', 4: '1' }), row({ 0: 'n2', 1: 'y', 2: 'number', 4: '1' })),
      many,
      new Set(),
      '0',
    )
    expect(plan.issues.map((issue) => [issue.line, issue.message]))
      .toEqual([[0, '一个租户最多保存 1000 个变量与函数']])
  })

  test('deleteMissing：缺失的位号进 DELETE；被画面引用的拦住并给原因', () => {
    const onlyNew = variableText(row({ 0: 'newone', 1: '新位号', 2: 'number', 4: '1' }))
    const screen = asset('scr', 'SCREEN', {
      scadaDrawing: { nodes: [{ id: 'n1', binding: { variableId: 'id-flow' } }] },
    })
    const plan = planVariableTable(onlyNew, [...existing, screen], new Set(['2002']), '0', true)
    expect(plan.rows.filter((item) => item.action === 'DELETE').map((item) => item.code)).toEqual(['nh3n'])
    expect(plan.deleted).toBe(1)
    expect(plan.issues.map((issue) => [issue.code, issue.message]))
      .toEqual([['flow', '位号仍被引用，未列入删除：scr']])
  })

  test('deleteMissing 关闭时缺失的位号既不删也不报（默认安全）', () => {
    const onlyNew = variableText(row({ 0: 'newone', 1: '新位号', 2: 'number', 4: '1' }))
    const plan = planVariableTable(onlyNew, existing, new Set(['2002']), '0')
    expect(plan.deleted).toBe(0)
    expect(plan.issues).toEqual([])
  })

  test('空点表 + deleteMissing：全部列为 DELETE，`canSave` 仍为 true', () => {
    const plan = planVariableTable('# 清空\n', existing, new Set(), '0', true)
    expect(plan.rows.map((item) => item.action)).toEqual(['DELETE', 'DELETE'])
    expect(plan.canSave).toBe(true)
  })

  test('空点表且不删缺失 → 一条 `点表没有可保存的变量` 都还没有，`canSave` 为 false', () => {
    // 这份文本没有任何行也没有任何问题，所以 `issues` 空、`rows` 空 —— 正是
    // service 里「点表没有可保存的变量」那句要为它存在的情形。
    const plan = planVariableTable('# 只有注释\n', [], new Set(), '0', true)
    expect(plan.issues).toEqual([])
    expect(plan.canSave).toBe(false)
  })
})

describe('planFunctionTable：与变量表同形，少一条设备归属', () => {
  const header = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型']

  test('未改动判 UNCHANGED；与变量重名报「变量或大屏」', () => {
    const text = [header.join('\t'), 'f1\t函数一\ta\tnumber\ta\t'].join('\n')
    const existing = [asset('f1', 'FUNCTION', { params: ['a'], body: 'a', returns: 'number' }, '函数一')]
    expect(planFunctionTable(text, existing, '3').rows[0]!.action).toBe('UNCHANGED')
    const clash = [asset('f1', 'VARIABLE', { type: 'number' })]
    expect(planFunctionTable(text, clash, '3').issues.map((issue) => issue.message))
      .toEqual(['标识与当前租户的变量或大屏重名'])
  })

  test('deleteMissing：仍被表达式引用的函数不进删除计划', () => {
    const text = [header.join('\t'), 'f1\t函数一\ta\tnumber\ta\t'].join('\n')
    const existing = [
      asset('f1', 'FUNCTION', { params: ['a'], body: 'a', returns: 'number' }, '函数一'),
      asset('f2', 'FUNCTION', { params: [], body: '1', returns: 'number' }, '函数二'),
      asset('v1', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: 'f2() + 1' }, '位号一'),
    ]
    const plan = planFunctionTable(text, existing, '0', true)
    expect(plan.rows.filter((item) => item.action === 'DELETE')).toEqual([])
    expect(plan.issues.map((issue) => [issue.code, issue.message]))
      .toEqual([['f2', '函数仍被引用，未列入删除：位号一']])
  })
})

describe('守卫：悬空引用与循环依赖', () => {
  const cyclic = [
    asset('a', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: 'b + 1' }),
    asset('b', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: 'a + 1' }),
  ]

  test('环被拦下，文案是 `存在循环依赖：a → b`', () => {
    expect(violations(cyclic, new Set(['a']))).toEqual(['存在循环依赖：a → b'])
    expect(failureOf(() => requireIntact(cyclic, new Set(['a']))).message)
      .toBe('画面引用校验未通过：存在循环依赖：a → b')
  })

  test('`scope` 之外的环不拦（既有脏数据不该阻断本次无关写入）', () => {
    expect(violations(cyclic, new Set(['other']))).toEqual([])
  })

  test('悬空引用带「名称（标识）+ 原因」', () => {
    const missing = [asset('x', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: 'nope + 1' }, 'X')]
    expect(violations(missing, new Set(['x']))).toEqual(['X（x）变量不存在：nope'])
  })

  test('本次写入全是图元时直接放行（不把整库送进解释器）', () => {
    // 一个引用不存在位号的图元内容：图元不产生引用边，所以恒为空。
    const symbol = asset('custom_a', 'SYMBOL', { category: 'x', width: 16, height: 16, parts: [] })
    expect(violations([symbol], new Set(['custom_a']))).toEqual([])
  })

  test('`scope` 为 null 时全量判定（工程包导入那一支）', () => {
    const missing = [
      asset('x', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: 'nope + 1' }, 'X'),
      asset('y', 'VARIABLE', { type: 'number', source: 'INTERNAL', value: 1 }, 'Y'),
    ]
    expect(violations(missing, null)).toEqual(['X（x）变量不存在：nope'])
  })

  test('脚本语法错误原样报出（解释器抛的唯一一类异常）', () => {
    const script = asset('s1', 'SCRIPT', { source: 'if (' }, '脚本一')
    const found = violations([script], new Set(['s1']))
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('脚本一（s1）')
  })

  test('`fallbackCycles` 只查环、忽略字符串字面量与形参', () => {
    expect(fallbackCycles(cyclic)).toEqual([['a', 'b']])
    // 字符串里提到同名标识符不算引用。
    const quoted = [
      asset('a', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: '"b" == "b" ? 1 : 2' }),
      asset('b', 'VARIABLE', { type: 'number', source: 'EXPRESSION', expression: '1' }),
    ]
    expect(fallbackCycles(quoted)).toEqual([])
    // 形参与自身标识符不算边。
    const local = [asset('f', 'FUNCTION', { params: ['f'], body: 'f + 1', returns: 'number' })]
    expect(fallbackCycles(local)).toEqual([])
  })
})
