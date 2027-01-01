import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { zipSync, strToU8 } from 'fflate'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { ExternalMarket } from '../backend/service/external-market.ts'

const id = 'std-plugin-retain'

function pack(version: string) {
  const manifest = {
    id, version, name: '保留测试', publisher: 'test', schemaVersion: 1, hostApi: 1,
    entry: { backend: 'backend/index.mjs', frontend: 'frontend/index.mjs' },
  }
  return Buffer.from(zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'backend/index.mjs': strToU8(`export default {name:'retain',apply(ctx){ctx.provide('test:retain',{version:'${version}'})}}`),
    'frontend/index.mjs': strToU8(`export default {name:'${version}', apply(){}}`),
  }))
}

async function setup() {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  const market = new ExternalMarket(new Context(), new ArtifactRepository(db), false)
  await market.start()
  return { db, market }
}

test('默认只保留最新 3 个版本', async () => {
  const { db, market } = await setup()
  try {
    for (const version of ['1.0.0', '1.0.1', '1.0.2', '1.0.3', '1.0.4']) await market.upload(pack(version))
    expect(market.retainVersions()).toBe(3)
    expect((await market.versions(id)).map(row => row.version)).toEqual(['1.0.4', '1.0.3', '1.0.2'])
    const rows = await db.query<{ version: string }>('SELECT version FROM runtime_plugin_artifact WHERE id=?', [id])
    expect(rows.map(row => row.version).sort()).toEqual(['1.0.2', '1.0.3', '1.0.4'])
  } finally { await market.stop(); await db.close() }
})

test('保留数可配置并持久化；当前运行版本即使更旧也不清理', async () => {
  const { db, market } = await setup()
  try {
    await market.upload(pack('1.0.0'))
    await market.change(id, 'install')
    await market.setAutoUpdate(id, false) // 固定 1.0.0，模拟手动回退
    for (const version of ['1.0.1', '1.0.2', '1.0.3']) await market.upload(pack(version))
    await market.setRetain(2)
    const versions = (await market.versions(id)).map(row => row.version)
    // 最新两个 + 正在运行的 1.0.0
    expect(versions).toEqual(['1.0.3', '1.0.2', '1.0.0'])
    expect(versions).toContain('1.0.0')
  } finally { await market.stop() }
  // 同一份数据库重启后读取的是保存过的设置。
  const restarted = new ExternalMarket(new Context(), new ArtifactRepository(db), false)
  try {
    await restarted.start()
    expect(restarted.retainVersions()).toBe(2)
  } finally { await restarted.stop(); await db.close() }
})

test('保留数必须是 1 到 20 的整数', async () => {
  const { db, market } = await setup()
  try {
    await expect(market.setRetain(0)).rejects.toThrow()
    await expect(market.setRetain(21)).rejects.toThrow()
    await expect(market.setRetain(Number.NaN)).rejects.toThrow()
    await market.setRetain(5)
    expect(market.retainVersions()).toBe(5)
  } finally { await market.stop(); await db.close() }
})

test('新上传的旧版本不会刚上传就被清理', async () => {
  const { db, market } = await setup()
  try {
    for (const version of ['2.0.0', '2.0.1', '2.0.2']) await market.upload(pack(version))
    const old = pack('1.9.9')
    await market.upload(old)
    expect((await market.versions(id)).map(row => row.version)).toContain('1.9.9')
  } finally { await market.stop(); await db.close() }
})
