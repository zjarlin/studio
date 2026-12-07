import { describe, expect, test } from 'bun:test'
import { EventSchemaError, validateEventData } from '../runtime/event-schema.ts'

describe('事件 data schema 校验', () => {
  test('缺少 schema 或空对象放行', () => {
    expect(() => validateEventData('alarm', undefined, { anything: 1 })).not.toThrow()
    expect(() => validateEventData('alarm', '', { anything: 1 })).not.toThrow()
    expect(() => validateEventData('alarm', '{}', { anything: 1 })).not.toThrow()
  })

  test('对象字段、必填项与嵌套类型按 Draft 7 检查', () => {
    const schema = JSON.stringify({
      type: 'object',
      required: ['code', 'level'],
      properties: {
        code: { type: 'string' },
        level: { type: 'integer', minimum: 1 },
        nested: {
          type: 'object',
          required: ['ok'],
          properties: { ok: { type: 'boolean' } },
        },
      },
      additionalProperties: false,
    })
    expect(() => validateEventData('alarm', schema, { code: 'RUN', level: 2, nested: { ok: true } }))
      .not.toThrow()
    expect(() => validateEventData('alarm', schema, { code: 'RUN', level: 2, nested: { ok: false } }))
      .not.toThrow()
  })

  test('校验失败报告实例路径与首条原因', () => {
    const schema = JSON.stringify({
      type: 'object',
      required: ['code'],
      properties: { code: { type: 'string' } },
    })
    let error: unknown
    try {
      validateEventData('trip', schema, { code: 42 })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(EventSchemaError)
    expect((error as EventSchemaError).eventKey).toBe('trip')
    expect((error as Error).message).toContain('/code')
  })

  test('非法 schema 文本与非法 schema 形状都明确失败', () => {
    expect(() => validateEventData('alarm', '{', {})).toThrow('事件 data schema 不是合法 JSON')
    expect(() => validateEventData('alarm', '[]', {})).toThrow('事件 data schema 必须是 JSON 对象')
    expect(() => validateEventData('alarm', '"text"', {})).toThrow('事件 data schema 必须是 JSON 对象')
  })

  test('任意 JSON 值的事件数据（标量/数组）也按 schema 检查', () => {
    const schema = JSON.stringify({ type: 'array', items: { type: 'number' } })
    expect(() => validateEventData('samples', schema, [1, 2.5])).not.toThrow()
    expect(() => validateEventData('samples', schema, [1, 'x'])).toThrow(EventSchemaError)
    const scalar = JSON.stringify({ type: 'string' })
    expect(() => validateEventData('state', scalar, 'RUN')).not.toThrow()
    expect(() => validateEventData('state', scalar, 1)).toThrow(EventSchemaError)
  })

  test('未知的 x-* 扩展不阻止校验', () => {
    const schema = JSON.stringify({ type: 'object', 'x-ui': { widget: 'textarea' } })
    expect(() => validateEventData('note', schema, { text: 'ok' })).not.toThrow()
  })

  // Ajv 6 → 8 的升级回归：`strict` 从 8 起默认 true，未知关键字会让 `compile()` 抛错，
  // 于是一条带 `x-dict-type` 的正常事件会被判成「schema 无效」。这条用例钉住扩展关键字
  // 与嵌套扩展（旧单测只覆盖顶层一处）。
  test('嵌在属性里的 x-* 扩展同样不阻止校验', () => {
    const schema = JSON.stringify({
      type: 'object',
      required: ['level'],
      properties: {
        level: { type: 'integer', minimum: 1, 'x-dict-type': 'alarm-level' },
        note: { type: 'string', 'x-editor': 'textarea' },
      },
      'x-sample-config': { mode: 'range' },
    })
    expect(() => validateEventData('alarm', schema, { level: 2, note: 'ok' })).not.toThrow()
    // 扩展关键字只在编译期被忽略，真正的约束不能因此失效。
    expect(() => validateEventData('alarm', schema, { level: 0 })).toThrow(EventSchemaError)
    expect(() => validateEventData('alarm', schema, {})).toThrow(EventSchemaError)
  })

  // Ajv 6 内置格式校验；Ajv 8 拆成 ajv-formats，不装的话 `format` 会被静默忽略
  // （错误的日期也放行）。这条钉住「格式仍然真的在检查」。
  test('format 关键字仍然真的校验（不因升级被静默忽略）', () => {
    const schema = JSON.stringify({
      type: 'object',
      properties: { at: { type: 'string', format: 'date-time' } },
    })
    expect(() => validateEventData('tick', schema, { at: '2026-12-07T10:00:00Z' })).not.toThrow()
    expect(() => validateEventData('tick', schema, { at: 'not-a-date' })).toThrow(EventSchemaError)
  })
})
