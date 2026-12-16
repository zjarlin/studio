import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { NotifyResolveService, render, templateParamsOf } from '../backend/service/notify-resolve-service.ts'
import { templateRefOf } from '../backend/service/notify-template-ref.ts'
import { fakeSqlClient } from './support/fake-db.ts'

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

  test('普通字符串、数字正常渲染，缺失键明确失败', () => {
    const variables = { name: '1号泵', level: 3 }
    expect(templateParamsOf('${name}-${level}-{missing}', variables)).toEqual({
      name: '1号泵',
      level: '3',
      missing: '',
    })
    expect(() => render('${name}-${level}-${missing}', variables))
      .toThrow('消息模板缺少变量：missing')
    expect(() => render('{{missing}}/{missing}', variables))
      .toThrow('消息模板缺少变量：missing')
  })

  test('渲染正文最多保留 2000 个 UTF-16 单元，缺失变量仍先失败', () => {
    expect(render('x'.repeat(2001), {})).toBe('x'.repeat(2000))
    expect(() => render(`${'x'.repeat(2000)}\${missing}`, {}))
      .toThrow('消息模板缺少变量：missing')
  })
})

describe('通知模板启用状态', () => {
  test('停用模板不被采用，查询未命中时回退默认正文', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE system_sms_template (code TEXT PRIMARY KEY, content TEXT, status INTEGER NOT NULL);
      CREATE TABLE system_mail_template (code TEXT PRIMARY KEY, content TEXT, status INTEGER NOT NULL);
      CREATE TABLE system_notify_template (code TEXT PRIMARY KEY, content TEXT, status INTEGER NOT NULL);
      INSERT INTO system_sms_template VALUES
        ('enabled', '启用短信正文', 1),
        ('disabled', '停用短信正文', 0),
        ('   ', '空白编码正文', 1),
        ('SMS:UPPER', '大写前缀短信', 1);
      INSERT INTO system_notify_template VALUES
        ('SMS:UPPER', '错误表中的正文', 1);
    `)
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      const rows = db.query(sql).all(...(params as never[])) as Record<string, unknown>[]
      return { rows, rowCount: rows.length }
    }
    const grm = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: execute,
      client: () => fakeSqlClient(execute, 'positional'),
    }
    const service = new NotifyResolveService({} as never, grm as never) as unknown as {
      templateContent(code: string | null | undefined, channel: number): Promise<string>
    }
    try {
      expect(await service.templateContent('sms:enabled', 1)).toBe('启用短信正文')
      expect(await service.templateContent('sms:disabled', 1))
        .toBe('${alarmContent}')
      expect(await service.templateContent('   ', 1))
        .toBe('${alarmContent}')
      // JVM 选表不区分大小写，但 removePrefix() 区分大小写，因此原编码整体进短信表。
      expect(await service.templateContent('SMS:UPPER', 1)).toBe('大写前缀短信')
      expect(templateRefOf('SMS:UPPER', 1)).toEqual({
        prefix: 'sms',
        rawCode: 'SMS:UPPER',
        table: 'system_sms_template',
      })
      expect(templateRefOf('   ', 1)).toEqual({
        prefix: 'sms',
        rawCode: '',
        table: 'system_sms_template',
      })
    } finally {
      db.close()
    }
  })
})
