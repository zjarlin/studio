import { describe, expect, test } from 'bun:test'
import { z } from 'zod'
import { ConfigCatalogService } from '../backend/infra-config/catalog-service.ts'
import type { ConfigCenterDb } from '../backend/infra-config/service.ts'
import { Env, registerEnvironment } from '../shared/environment/config.ts'

registerEnvironment('probe-catalog-sensitive', z.object({
  PROBE_CATALOG_SECRET: z.string().optional(),
  PROBE_CATALOG_PLAIN: z.string().optional(),
}))

function catalogWith(rows: readonly Record<string, unknown>[]): ConfigCatalogService {
  const db: ConfigCenterDb = {
    queries: (() => ({ list: async () => rows })) as unknown as ConfigCenterDb['queries'],
  }
  return new ConfigCatalogService(db)
}

describe('配置目录的敏感键可编辑但不回显值', () => {
  test('默认值里的敏感键是 masked + configured + value 空，但不再据此标成只读', async () => {
    const catalog = catalogWith([])
    catalog.captureDefaults(new Env({
      PROBE_CATALOG_SECRET: 'top-secret',
      PROBE_CATALOG_PLAIN: 'plain',
    }))
    const entries = await catalog.list()
    expect(entries.find((row) => row.key === 'PROBE_CATALOG_SECRET')).toMatchObject({
      masked: true, configured: true, value: '', readOnly: false,
    })
    expect(entries.find((row) => row.key === 'PROBE_CATALOG_PLAIN')).toMatchObject({
      masked: false, configured: true, value: 'plain', readOnly: false,
    })
    expect(JSON.stringify(entries)).not.toContain('top-secret')
  })

  test('库里的敏感覆盖值同样不回显，并且仍可继续编辑', async () => {
    const catalog = catalogWith([
      { id: '7', key: 'PROBE_CATALOG_SECRET', value: 'db-secret', remark: '探测密钥', deletable: true, visible: true },
    ])
    const entries = await catalog.list()
    expect(entries.find((row) => row.key === 'PROBE_CATALOG_SECRET')).toMatchObject({
      id: '7', masked: true, configured: true, value: '', readOnly: false, description: '探测密钥',
    })
    expect(JSON.stringify(entries)).not.toContain('db-secret')
  })
})
