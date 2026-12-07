import { describe, expect, test } from 'bun:test'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { render, templateParamsOf } from '../backend/service/notify-resolve-service.ts'

/**
 * 通知模板变量的数字文本保真。
 *
 * `/iot/notify-policy/dispatch` 的请求体经 `receiveJsonBody()` → `parseJsonPreservingIntegers()`：
 * 19 位整数在值上是舍过的 `number`，原文只记在「父容器 + 槽位」旁表里。短信网关与
 * 发送记录要的是字符串，`String(value)` 会把旁表整个绕过去，落到 `…8000`；
 * 库里的 `jsonb` 原文经 `parseJsonPreservingNumbers()` 后是 `JSON.rawJSON` 标记，
 * `String(标记)` 直接抛 `TypeError`。两条都要在同一个取值点收口。
 */

const HUGE = '2080523674778288136'

describe('通知模板变量文本保真', () => {
  test('旁表里的 19 位整数按原文进 Token 参数与渲染正文', () => {
    const body = parseJsonPreservingIntegers(`{"variables":{"serial":${HUGE}}}`) as {
      variables: Record<string, unknown>
    }

    expect(templateParamsOf('${serial}', body.variables)).toEqual({ serial: HUGE })
    expect(render('设备 ${serial} 告警', body.variables)).toBe(`设备 ${HUGE} 告警`)
  })

  test('保真标记（库里 jsonb 原文）取 token 原文，不抛 TypeError', () => {
    const body = parseJsonPreservingNumbers(`{"variables":{"serial":${HUGE},"detail":20.0}}`) as {
      variables: Record<string, unknown>
    }

    expect(templateParamsOf('{serial}|{detail}', body.variables)).toEqual({
      serial: HUGE,
      detail: '20.0',
    })
    expect(render('${serial}/${detail}', body.variables)).toBe(`${HUGE}/20.0`)
  })

  test('普通字符串、数字与缺失键保持既有口径', () => {
    const variables = { name: '1号泵', level: 3 }
    expect(templateParamsOf('${name}-${level}-{missing}', variables)).toEqual({
      name: '1号泵',
      level: '3',
      missing: '',
    })
    expect(render('${name}-${level}-${missing}', variables)).toBe('1号泵-3-${missing}')
  })
})
