import { describe, expect, test } from 'bun:test'
import type { ContractOperationDb } from '@zjarlin/system-api/backend'
import { createTestMailLog } from '../backend/service/mail-send.ts'

/**
 * `POST /system/mail-template/send-mail` 的**校验顺序**（不连库）。
 *
 * 这条端点是本仓「形状 vs 业务」两阶段最反直觉的一个：
 * `MailApplicationServiceImpl.createTestMailLog` 的第一句是
 * `request.templateCode.requiredTrim("模板编码不能为空")`，看起来「模板编码先」——
 * 但 Jackson 读整个 `MailTemplateSendCommand` 比它更早，于是**别的字段形状坏**
 * 会先炸，哪怕模板编码本身也空。
 *
 * 只有 `requiredTrim`（真业务校验）留在原位置：`{"templateCode":null,"mails":null}`
 * 给的是 `模板编码不能为空`，而不是 body shape —— 因为 `mails: null` 是合法形状。
 */

const BODY_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'
const TEMPLATE_NOT_FOUND = '邮件模板不存在'
const CODE_EMPTY = '模板编码不能为空'
const MAILS_EMPTY = '收件邮箱不能为空'

interface TemplateRow {
  readonly id: string
  readonly code: string
  readonly accountId: string | null
  readonly title: string | null
  readonly content: string | null
}

/** 假库：模板按 code 查（`limit: 2` 用于区分 0/1/多行），插入记账。 */
function fakeDb(templates: readonly TemplateRow[]): {
  db: ContractOperationDb
  inserted: Record<string, unknown>[]
} {
  const inserted: Record<string, unknown>[] = []
  const db = {
    pages(model: string) {
      return {
        async page(query: { readonly filters: readonly Record<string, unknown>[]; readonly limit: number }) {
          if (model === 'MailTemplateRecord') {
            const code = query.filters.find((f) => f['property'] === 'code')?.['value']
            const matched = templates.filter((row) => row.code === code)
            return { rows: matched.slice(0, query.limit), total: String(matched.length) }
          }
          // `MailAccountRecord`：本组用例没有账号，一律查不到。
          return { rows: [], total: '0' }
        },
      }
    },
    inserts() {
      return {
        async values(row: Record<string, unknown>) {
          inserted.push(row)
          return 1
        },
      }
    },
  } as unknown as ContractOperationDb
  return { db, inserted }
}

function contextOf(userId: number | null = 1): never {
  return { principal: userId === null ? null : { userId }, visitTenantId: 2002 } as never
}

const TEMPLATE: TemplateRow = {
  id: '2126898481453551616', code: 'cd', accountId: null, title: 'T ${name}', content: 'hi ${name}',
}

describe('createTestMailLog：形状校验先于业务校验', () => {
  test('别的字段形状坏时，赢过「模板编码不能为空」', async () => {
    // 这是本端点最容易写错的一格（实测 `:48095`）。
    const { db } = fakeDb([TEMPLATE])
    await expect(createTestMailLog(db, contextOf(), { templateCode: '  ', mails: 'a@b.com' }))
      .rejects.toThrow(BODY_SHAPE)
    await expect(createTestMailLog(db, contextOf(), { templateCode: '', templateParams: [1] }))
      .rejects.toThrow(BODY_SHAPE)
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: [], templateParams: [1] }))
      .rejects.toThrow(BODY_SHAPE)
  })

  test('形状坏也赢过「模板不存在」', async () => {
    // `{"templateCode":"nope","mails":"x"}` 在 JVM 上是 body shape，不是「模板不存在」。
    const { db } = fakeDb([TEMPLATE])
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'nope', mails: 'x' }))
      .rejects.toThrow(BODY_SHAPE)
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'nope', mails: [null] }))
      .rejects.toThrow(BODY_SHAPE)
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'nope', templateParams: [1] }))
      .rejects.toThrow(BODY_SHAPE)
  })

  test('形状都对，才轮到 `requiredTrim` 的业务文案', async () => {
    const { db } = fakeDb([TEMPLATE])
    for (const body of [
      {},
      { templateCode: null },
      { templateCode: '' },
      { templateCode: '  ' },
      { templateCode: null, mails: null },
    ]) {
      await expect(createTestMailLog(db, contextOf(), body)).rejects.toThrow(CODE_EMPTY)
    }
  })

  test('模板编码是标量时转文本去查（123 / true 不是 400）', async () => {
    // 实测：`{"templateCode":123}` 走业务 → `邮件模板不存在`（拿 "123" 去查）。
    const { db } = fakeDb([TEMPLATE])
    await expect(createTestMailLog(db, contextOf(), { templateCode: 123 }))
      .rejects.toThrow(TEMPLATE_NOT_FOUND)
    await expect(createTestMailLog(db, contextOf(), { templateCode: true }))
      .rejects.toThrow(TEMPLATE_NOT_FOUND)
    // 而容器是 body shape。
    await expect(createTestMailLog(db, contextOf(), { templateCode: {} }))
      .rejects.toThrow(BODY_SHAPE)
    await expect(createTestMailLog(db, contextOf(), { templateCode: [] }))
      .rejects.toThrow(BODY_SHAPE)
  })

  test('「模板不存在」先于「收件邮箱不能为空」', async () => {
    const { db } = fakeDb([TEMPLATE])
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'nope', mails: [] }))
      .rejects.toThrow(TEMPLATE_NOT_FOUND)
    // 模板存在、收件人为空 → 那一条业务码。
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: [] }))
      .rejects.toThrow(MAILS_EMPTY)
    // `mail: "  "` trim 后为空，与 `mails: []` 同一条。
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: [], mail: '  ' }))
      .rejects.toThrow(MAILS_EMPTY)
  })

  test('同一 code **两行**当不存在（`singleOrNull()` 语义）', async () => {
    const { db } = fakeDb([TEMPLATE, { ...TEMPLATE, id: '2' }])
    await expect(createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: ['a@b.com'] }))
      .rejects.toThrow(TEMPLATE_NOT_FOUND)
  })

  test('匿名 401', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await expect(createTestMailLog(db, contextOf(null), { templateCode: 'cd', mails: ['a@b.com'] }))
      .rejects.toThrow('未登录或令牌已失效')
    expect(inserted.length).toBe(0)
  })
})

describe('createTestMailLog：落库口径', () => {
  test('`mails` 元素**不 trim**，单个 `mail` 要 trim，然后 distinct 保首次', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(), {
      templateCode: 'cd',
      mails: ['  pad  ', 'x@y', 'x@y'],
      mail: '  z@w.com  ',
    })
    expect(inserted[0]?.['toMails']).toBe(JSON.stringify(['  pad  ', 'x@y', 'z@w.com']))
  })

  test('`mails` 在前、`mail` 在后（顺序可见）', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: ['x@y'], mail: 'z@w.com' })
    expect(inserted[0]?.['toMails']).toBe(JSON.stringify(['x@y', 'z@w.com']))
  })

  test('`ccMails` / `bccMails` 恒为 `[]`（请求里的被忽略）', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(), {
      templateCode: 'cd', mails: ['a@b.com'], ccMails: ['c@d.com'],
    } as never)
    expect(inserted[0]?.['ccMails']).toBe('[]')
    expect(inserted[0]?.['bccMails']).toBe('[]')
  })

  test('`user_type` 是邮件域的 `1`，不是 principal 的 `2`', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(42), { templateCode: 'cd', mails: ['a@b.com'] })
    expect(inserted[0]?.['userType']).toBe(1)
    expect(inserted[0]?.['userId']).toBe('42')
    expect(inserted[0]?.['creator']).toBe('42')
  })

  test('模板参数渲染进标题与正文，`null` 值渲染成空串', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(), {
      templateCode: 'cd', mails: ['a@b.com'], templateParams: { name: 'ZO', z: null },
    })
    expect(inserted[0]?.['title']).toBe('T ZO')
    expect(inserted[0]?.['content']).toBe('hi ZO')
    // `params` 落的是 JSON 文本，`null` 已经转成 `""`。
    expect(inserted[0]?.['params']).toBe(JSON.stringify({ name: 'ZO', z: '' }))
  })

  test('`send_status` 是 `MAIL_SEND_SUCCESS`(10)，`from_mail` 随账号缺席为 null', async () => {
    const { db, inserted } = fakeDb([TEMPLATE])
    await createTestMailLog(db, contextOf(), { templateCode: 'cd', mails: ['a@b.com'] })
    expect(inserted[0]?.['sendStatus']).toBe(10)
    expect(inserted[0]?.['fromMail']).toBeNull()
    expect(inserted[0]?.['accountId']).toBeNull()
    expect(String(inserted[0]?.['sendMessageId'])).toStartWith('mail-')
  })
})
