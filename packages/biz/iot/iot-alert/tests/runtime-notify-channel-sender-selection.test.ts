/**
 * 运行时通知渠道的首行选择。
 *
 * `RuntimeNotifyChannelSender` 在模板未指定账号/渠道时要取库内第一条配置。投影为了
 * 保住 bigint 精度会把 id 转成文本，SQLite 的 `ORDER BY id` 会优先命中这个输出别名；
 * 一位数与两位数并存时会先取 `10` 而不是 `8`。这里直接验证私有选择器的 SQL 结果，
 * 不触发真实 SMTP 或短信网关。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { RuntimeNotifyChannelSender } from '../backend/service/runtime-notify-channel-sender.ts'
import type { DeliveryPlan } from '../backend/service/delivery-repository.ts'
import { fakeSqlClient } from './support/fake-db.ts'

const LARGE_USER = '9223372036854775807'

interface SelectionInternals {
  mailAccount(accountId: string | null): Promise<{ readonly mail: string } | null>
  smsChannel(channelId: string | null): Promise<{ readonly id: string; readonly code: string } | null>
}

interface WebSocketInternals {
  sendWebSocket(plan: DeliveryPlan): { readonly ok: boolean }
}

function databaseForSelection(): Database {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE system_mail_account (
      id INTEGER PRIMARY KEY, mail TEXT, username TEXT, password TEXT, host TEXT, port INTEGER,
      ssl_enable INTEGER, starttls_enable INTEGER
    );
    CREATE TABLE system_sms_channel (
      id INTEGER PRIMARY KEY, code TEXT, signature TEXT, api_key TEXT, api_secret TEXT, callback_url TEXT
    );
    INSERT INTO system_mail_account(id,mail,username,password,host,port,ssl_enable,starttls_enable)
    VALUES (8,'first@example.test','u8','p','smtp8',25,0,0),
           (10,'later@example.test','u10','p','smtp10',25,0,0);
    INSERT INTO system_sms_channel(id,code,signature,api_key,api_secret,callback_url)
    VALUES (9,'FIRST','first','k9','s9',NULL),
           (10,'LATER','later','k10','s10',NULL);
  `)
  return db
}

function senderOf(db: Database, sockets: unknown = {}): SelectionInternals {
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const rows = db.query(sql).all(...(params as never[])) as Record<string, unknown>[]
    return { rows, rowCount: rows.length }
  }
  const grm = {
    dialect: 'sqlite' as const,
    placeholder: 'positional' as const,
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    query: execute,
    client: () => fakeSqlClient(execute, 'positional'),
  }
  return new RuntimeNotifyChannelSender(grm as never, sockets as never) as unknown as SelectionInternals
}

describe('运行时通知渠道首行选择', () => {
  test('未指定邮件账号时按整数 id 取第一条，不按文本把 10 排到 8 前', async () => {
    const db = databaseForSelection()
    try {
      const account = await senderOf(db).mailAccount(null)
      expect(account?.mail).toBe('first@example.test')
    } finally {
      db.close()
    }
  })

  test('未指定短信渠道时按整数 id 取第一条，不按文本把 10 排到 9 前', async () => {
    const db = databaseForSelection()
    try {
      const channel = await senderOf(db).smsChannel(null)
      expect(channel?.id).toBe('9')
      expect(channel?.code).toBe('FIRST')
    } finally {
      db.close()
    }
  })

  test('WebSocket 19 位用户编号按十进制原文定向，不经过 Number', () => {
    const db = databaseForSelection()
    const recipients: string[] = []
    const sockets = {
      sendToUser: (userId: string) => {
        recipients.push(userId)
        return 1
      },
    }
    try {
      const sender = senderOf(db, sockets) as unknown as WebSocketInternals
      const result = sender.sendWebSocket({
        eventId: 'evt-large-user',
        policyId: '1',
        level: 3,
        channel: 4,
        recipient: LARGE_USER,
        message: '温度过高',
        templateCode: null,
      })
      expect(result.ok).toBe(true)
      expect(recipients).toEqual([LARGE_USER])
    } finally {
      db.close()
    }
  })
})
