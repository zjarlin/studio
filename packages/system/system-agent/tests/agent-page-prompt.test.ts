import { expect, test } from 'bun:test'
import Database from 'better-sqlite3'
import { AgentStore } from '../backend/service/agent-store.ts'
import { AgentService } from '../backend/service/agent-service.ts'

function database() {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE platform_agent_definition (
    id INTEGER PRIMARY KEY, agent_code TEXT NOT NULL, name TEXT NOT NULL, model_code TEXT NOT NULL,
    instructions TEXT NOT NULL, tool_codes TEXT NOT NULL DEFAULT '[]', structured_output TEXT NOT NULL,
    status INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1,
    create_time TEXT DEFAULT CURRENT_TIMESTAMP, update_time TEXT, creator INTEGER, updater INTEGER
  )`)
  const query = async (text: string, params: unknown[] = []) => {
    const statement = db.prepare(text)
    if (!statement.reader) { statement.run(...params); return { rows: [] } }
    return { rows: statement.all(...params) }
  }
  const dbPort = {
    connection: () => ({ dialect: 'sqlite', placeholder: () => '?' }),
    query,
    transaction: async (fn: (session: { query: typeof query }) => Promise<unknown>) => {
      db.exec('BEGIN')
      try { const result = await fn({ query }); db.exec('COMMIT'); return result }
      catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  return { db, port: dbPort }
}

test('页面提示词按 page:<key> 落库，保存后可再次读取并更新', async () => {
  const { db, port } = database()
  const store = new AgentStore(port as never)
  expect(await store.pagePrompt('/system/notice')).toBeNull()
  const created = await store.savePagePrompt('/system/notice', '你是公告助手', 'demo-model', 7)
  expect(created).toEqual({ pageKey: '/system/notice', prompt: '你是公告助手', modelCode: 'demo-model' })
  expect(await store.pagePrompt('/system/notice')).toEqual(created)
  const row = db.prepare('SELECT agent_code, name, status FROM platform_agent_definition').get() as Record<string, unknown>
  expect(row).toMatchObject({ agent_code: 'page:/system/notice', name: '页面助手 · /system/notice', status: 1 })

  const updated = await store.savePagePrompt('/system/notice', '新提示词', undefined, 8)
  expect(updated).toEqual({ pageKey: '/system/notice', prompt: '新提示词', modelCode: 'demo-model' })
})

test('AgentService 校验页面标识、提示词长度并透传保存', async () => {
  const calls: unknown[][] = []
  const store = {
    pagePrompt: async (key: string) => { calls.push(['get', key]); return null },
    savePagePrompt: async (key: string, prompt: string, modelCode: string | undefined, userId: number) => {
      calls.push(['save', key, prompt, modelCode, userId])
      return { pageKey: key, prompt, modelCode: modelCode ?? '' }
    },
  }
  const service = new AgentService(store as never, {} as never, {} as never)
  expect(await service.pagePrompt(' notice ')).toEqual({ pageKey: 'notice', prompt: '', modelCode: '' })
  await expect(service.pagePrompt('')).rejects.toThrow('页面标识不能为空')
  await expect(service.savePagePrompt({ pageKey: 'notice', prompt: 'x'.repeat(32001) }, 1)).rejects.toThrow('32000')
  const saved = await service.savePagePrompt({ pageKey: 'notice', prompt: '新', modelCode: 'm' }, 2)
  expect(saved).toEqual({ pageKey: 'notice', prompt: '新', modelCode: 'm' })
  expect(calls).toEqual([['get', 'notice'], ['save', 'notice', '新', 'm', 2]])
  await expect(service.pagePrompt('x'.repeat(121))).rejects.toThrow('120')
})
