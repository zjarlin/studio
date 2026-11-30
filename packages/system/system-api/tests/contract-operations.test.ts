import { describe, expect, test } from 'bun:test'
import {
  operationBodyLong,
  operationBodyObject,
  operationBodyText,
  receiveOperationBody,
  requireBodyLong,
  requireBodyText,
} from '../backend/contract-operations.ts'

/**
 * 契约操作内核的**入参判据**。
 *
 * 这一层的每一条都对应一类在 JVM 上实测过的行为（`:48095`，`wt_user_probe`），
 * 而不是「防御性编程」。判据写错的后果是**静默分叉**：同一个请求在 JVM 上 200、
 * 在 TS 上 400，或者在两边都 200 但落库值不同 —— 只有对拍能发现，而用例能在
 * 没有 JVM 的机器上先拦住它。
 *
 * 三个函数族：
 *
 * | 函数族 | 复刻的是 | 判据来源 |
 * | --- | --- | --- |
 * | `receiveOperationBody` | JSON 文本 → 对象，**保留超大整数原文** | Jackson 读数字的精度语义 |
 * | `operationBodyLong` / `requireBodyLong` | `Long` / `Long?` 属性 | `NumberDeserializers.LongDeserializer` |
 * | `operationBodyText` / `requireBodyText` | `String` / `String?` 属性 | `StringDeserializer` |
 * | `operationBodyObject` | 嵌套 DTO（`processor`） | 该 DTO 的 `id` 非空 |
 */

const BODY_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'

/** 记下一次抛错（只关心文案，`platformError` 的 kind/status 由平台层用自己的用例守）。 */
function failureOf(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    return (error as Error).message
  }
  return '<没有抛错>'
}

describe('receiveOperationBody：保留超大整数的原文', () => {
  test('19 位雪花号不经 number 中转，逐位保真', () => {
    // 这条是本层存在的**唯一理由**。`JSON.parse` 单跑会给
    // 2126811930165989400（邻近值），从此指不回那一行 —— 实测在
    // `POST /iot/fault-alarm/process` 上表现为「JVM 200 已处理 / TS 不存在」。
    const body = receiveOperationBody('{"id":2126811930165989376}')
    expect(body['id']).toBe('2126811930165989376')
    expect(typeof body['id']).toBe('string')
    // 反证：原生 `JSON.parse` 在这一句上就已经丢了精度。
    expect(String((JSON.parse('{"id":2126811930165989376}') as { id: number }).id))
      .not.toBe('2126811930165989376')
  })

  test('嵌套对象与数组里的超大整数同样保真', () => {
    const body = receiveOperationBody(
      '{"processor":{"id":9223372036854775807},"ids":[12345678901234567890]}',
    )
    expect((body['processor'] as Record<string, unknown>)['id']).toBe('9223372036854775807')
    expect((body['ids'] as readonly unknown[])[0]).toBe('12345678901234567890')
  })

  test('安全整数与浮点**保持 number**（不把普通数字也变成字符串）', () => {
    // 若把整数值一律转串，`{"n":1}` 会从 `1` 变成 `"1"`，落进 jsonb 列就变了形状。
    const body = receiveOperationBody('{"n":1,"f":1.5,"neg":-42,"big":9007199254740993}')
    expect(body['n']).toBe(1)
    expect(body['f']).toBe(1.5)
    expect(body['neg']).toBe(-42)
    // 2^53+1：不安全，保原文。
    expect(body['big']).toBe('9007199254740993')
  })

  test('非对象与坏 JSON 都是 body shape 400', () => {
    for (const raw of ['', '   ', '[]', '123', '"x"', 'true', 'null', '{', '{}x']) {
      expect(failureOf(() => receiveOperationBody(raw))).toBe(BODY_SHAPE)
    }
  })
})

describe('operationBodyLong：Long / Long? 的六类输入', () => {
  test('数字：安全整数原样，浮点截断（JVM 是 getLongValue）', () => {
    expect(operationBodyLong({ id: 1 }, 'id')).toBe('1')
    expect(operationBodyLong({ id: -1 }, 'id')).toBe('-1')
    // 1.9 → 1、-0.5 → 0：向零截断，不是四舍五入。
    expect(operationBodyLong({ id: 1.9 }, 'id')).toBe('1')
    expect(operationBodyLong({ id: -0.5 }, 'id')).toBe('0')
  })

  test('字符串：trim、正号、前导零都收，规范成十进制', () => {
    expect(operationBodyLong({ id: ' 1 ' }, 'id')).toBe('1')
    expect(operationBodyLong({ id: '+1' }, 'id')).toBe('1')
    expect(operationBodyLong({ id: '0001' }, 'id')).toBe('1')
    expect(operationBodyLong({ id: '-0001' }, 'id')).toBe('-1')
  })

  test('**字符串**形态的浮点与指数是 400（Long.parseLong 不认）', () => {
    // 与数字形态**相反**：`{"id":1.5}` 收（截断），`{"id":"1.5"}` 拒。
    // 这条不对称来自两个反序列化器，照抄。
    for (const raw of ['1.5', '1.9', '-0.5', '1e3', '1E3']) {
      expect(failureOf(() => operationBodyLong({ id: raw }, 'id'))).toBe(BODY_SHAPE)
    }
  })

  test('空串 / "null" / 容器 / 布尔 都是 400', () => {
    for (const raw of ['', '  ', 'null', 'abc', [], {}, true, false]) {
      expect(failureOf(() => operationBodyLong({ id: raw }, 'id'))).toBe(BODY_SHAPE)
    }
  })

  test('long 边界：之内收、之外 400', () => {
    expect(operationBodyLong({ id: '9223372036854775807' }, 'id')).toBe('9223372036854775807')
    expect(operationBodyLong({ id: '-9223372036854775808' }, 'id')).toBe('-9223372036854775808')
    expect(failureOf(() => operationBodyLong({ id: '9223372036854775808' }, 'id'))).toBe(BODY_SHAPE)
    expect(failureOf(() => operationBodyLong({ id: '-9223372036854775809' }, 'id'))).toBe(BODY_SHAPE)
    // 数字形态同样按 long 判（`Number.isFinite` 不够：1e30 是有限的但越界）。
    expect(failureOf(() => operationBodyLong({ id: 1e30 }, 'id'))).toBe(BODY_SHAPE)
  })

  test('缺键与 null 回 undefined；requireBodyLong 把它们变成 400', () => {
    expect(operationBodyLong({}, 'id')).toBeUndefined()
    expect(operationBodyLong({ id: null }, 'id')).toBeUndefined()
    expect(failureOf(() => requireBodyLong({}, 'id'))).toBe(BODY_SHAPE)
    expect(failureOf(() => requireBodyLong({ id: null }, 'id'))).toBe(BODY_SHAPE)
  })
})

describe('operationBodyObject：嵌套 DTO 的内层 id 必须给', () => {
  test('缺键 / null 当「没给」（不是 400）', () => {
    expect(operationBodyObject({}, 'processor')).toBeUndefined()
    expect(operationBodyObject({ processor: null }, 'processor')).toBeUndefined()
  })

  test('内层 id 齐全时原样返回', () => {
    expect(operationBodyObject({ processor: { id: 777 } }, 'processor'))
      .toEqual({ id: 777 })
    expect(operationBodyObject({ processor: { id: ' 1 ' } }, 'processor'))
      .toEqual({ id: ' 1 ' })
  })

  test('`{}` / `id: null` / `id: ""` / `id: "null"` 都是 body shape 400', () => {
    // 这一格曾经是**真缺陷**：只判「是不是对象」时 `{"processor":{}}` 会走到
    // 「告警不存在」，而 JVM 在反序列化阶段就 400 —— 因为 `processor.id` 非空。
    for (const raw of [{}, { id: null }, { id: '' }, { id: '  ' }, { id: 'null' }]) {
      expect(failureOf(() => operationBodyObject({ processor: raw }, 'processor'))).toBe(BODY_SHAPE)
    }
  })

  test('非对象（数组 / 字符串 / 数字 / 布尔）都是 400', () => {
    for (const raw of [[], [1], 'x', 1, true]) {
      expect(failureOf(() => operationBodyObject({ processor: raw }, 'processor'))).toBe(BODY_SHAPE)
    }
  })
})

describe('operationBodyText / requireBodyText：StringDeserializer', () => {
  test('标量（数字、布尔）转文本后走业务，容器才 400', () => {
    // 实测：`{"templateCode":123}` 在 JVM 上是 `1002000999 邮件模板不存在`
    // （拿 "123" 去查），而 `{"templateCode":{}}` 是 body shape 400。
    expect(requireBodyText({ templateCode: 123 }, 'templateCode', '模板编码不能为空')).toBe('123')
    expect(requireBodyText({ templateCode: 0 }, 'templateCode', '模板编码不能为空')).toBe('0')
    expect(requireBodyText({ templateCode: true }, 'templateCode', '模板编码不能为空')).toBe('true')
    expect(requireBodyText({ templateCode: false }, 'templateCode', '模板编码不能为空')).toBe('false')
  })

  test('缺键 / null / 空白 → 业务文案（不是 body shape）', () => {
    for (const body of [{}, { templateCode: null }, { templateCode: '' }, { templateCode: '   ' }]) {
      expect(failureOf(() => requireBodyText(body, 'templateCode', '模板编码不能为空')))
        .toBe('模板编码不能为空')
    }
  })

  test('容器 → body shape 400', () => {
    for (const raw of [{}, { a: 1 }, [], [1]]) {
      expect(failureOf(() => requireBodyText({ templateCode: raw }, 'templateCode', 'x')))
        .toBe(BODY_SHAPE)
    }
  })

  test('返回值已 trim 且非空', () => {
    expect(requireBodyText({ k: '  v  ' }, 'k', 'x')).toBe('v')
    expect(operationBodyText({ k: '  v  ' }, 'k')).toBe('v')
    // 可选版本把「非字符串」当缺席（它不是 Jackson 的 String，而是调用方的可选读法）。
    expect(operationBodyText({ k: 1 }, 'k')).toBeUndefined()
    expect(operationBodyText({ k: '   ' }, 'k')).toBeUndefined()
  })
})
