import { expect, test } from 'bun:test'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import { rawJsonNumber } from '../../shared/json-token.ts'
import { OperationExecutionService, type OperationDbConnection } from '../service/operation-execution-service.ts'

const HIGH_TENANT_ID = '9007199254740993'

test('操作 claim 以文本保留高位 tenant_id', async () => {
  const inserted: unknown[][] = []
  const record = {
    id: '9007199254740994',
    request_key: 'precision-request',
    matches: true,
    kind: 'WRITE',
    configuration_revision: '1',
    interaction_key: 'temperature',
    state: 'PENDING',
    input: '{"key":"temperature","value":1,"requestKey":"precision-request"}',
    result: null,
    created_at: '2026-01-01T00:00:00Z',
    completed_at: null,
  }
  const rawRows = async (sql: string, params: readonly unknown[] = []) => {
    if (sql.includes('FROM iot_assembly_state')) {
      const rows = [[HIGH_TENANT_ID, '1', 1]]
      recordRawSqlMeta(rows, { rowCount: 1, columns: ['tenant_id', 'revision', 'enabled'] })
      return rows
    }
    if (sql.startsWith('INSERT INTO iot_operation')) {
      inserted.push([...params])
      const rows: unknown[][] = []
      recordRawSqlMeta(rows, { rowCount: 1, columns: [] })
      return rows
    }
    const columns = Object.keys(record)
    const rows = [columns.map((column) => record[column as keyof typeof record])]
    recordRawSqlMeta(rows, { rowCount: 1, columns })
    return rows
  }
  const session = {
    query: async <T extends object>(sql: string, params: readonly unknown[] = []) => {
      if (sql.includes('FROM iot_assembly_state')) {
        return {
          rows: [{ tenant_id: HIGH_TENANT_ID, revision: '1', enabled: 1 }] as T[],
          rowCount: 1,
        }
      }
      if (sql.startsWith('INSERT INTO iot_operation')) {
        inserted.push([...params])
        return { rows: [] as T[], rowCount: 1 }
      }
      return { rows: [record as T], rowCount: 1 }
    },
    sql: { rawSql: rawRows },
  }
  const db = {
    dialect: () => 'sqlite' as const,
    query: async () => ({ rows: [], rowCount: 0 }),
    client: () => ({ rawSql: rawRows }),
    transaction: async <T>(work: (current: typeof session) => Promise<T>) => work(session),
  } as unknown as OperationDbConnection
  const views = {
    view: async () => ({
      nodeId: '9007199254740994',
      revision: '1',
      configuration: {
        enabled: true,
        properties: [{ key: 'temperature', writeAddress: 'holding:1' }],
        actions: [],
      },
    }),
  }
  const service = new OperationExecutionService(db as never, views as never)

  await service.execute('device', '9007199254740995', '2002', 'WRITE', {
    expectedRevision: '1',
    key: 'temperature',
    value: { nested: rawJsonNumber('9223372036854775807') },
    requestKey: 'precision-request',
  })

  expect(inserted[0]?.[1]).toBe(HIGH_TENANT_ID)
  expect(String(inserted[0]?.[8])).toContain('"nested":9223372036854775807')
})
