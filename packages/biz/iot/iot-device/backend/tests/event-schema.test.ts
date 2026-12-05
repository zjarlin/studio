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
})
