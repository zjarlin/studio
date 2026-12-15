import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { zipSync, strToU8 } from 'fflate'
import { Db } from '@zjarlin/tgm-ext/backend'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { readIndex, verifyArtifact, type Download } from '../backend/model/artifact.ts'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { ExternalMarket } from '../backend/service/external-market.ts'

const index = new URL('https://example.com/market/index.json')
const id = 'std-plugin-test'

function pack(version: string, bad = false, extra: Record<string, Uint8Array> = {}) {
  const manifest = { id, version, name: '测试', publisher: 'test', schemaVersion: 1, hostApi: 1,
    entry: { backend: 'backend/index.mjs', frontend: 'frontend/index.mjs' } }
  const bytes = Buffer.from(zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'backend/index.mjs': strToU8(bad ? 'throw new Error("故障注入")' :
      `export default {name:'test',apply(ctx){ctx.provide('test:release',{version:'${version}'})}}`),
    'frontend/index.mjs': strToU8(`export default {name:'${version}', apply(){}}`), ...extra,
  }))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { bytes, row: { id, version, sha256, path: `${version}.stdplug` } }
}

test('不接受越界路径、错误摘要、入口冒名及重定向', async () => {
  const { bytes, row } = pack('1.0.0', false, { '../evil': strToU8('x') })
  expect(() => verifyArtifact(bytes, row, 'test')).toThrow('不支持')
  const ok = pack('1.0.0')
  expect(() => verifyArtifact(ok.bytes, row, 'test')).toThrow('摘要')
  expect(() => verifyArtifact(ok.bytes, { ...ok.row, version: '2.0.0' }, 'test')).toThrow('不匹配')
  await expect(readIndex(index, async () => Response.redirect('https://example.com/other'))).rejects.toThrow('下载失败')
  await expect(readIndex(index, async () => Response.json({ plugins: [{ ...row, path: '//other/x.stdplug' }] }))).rejects.toThrow('相对路径')
})

test('按摘要落库、自动升级、失败回退、离线恢复、停用跟新与卸载停止跟随', async () => {
  const root = new Context()
  const dbFiber = await root.plugin(Db, { driver: 'better-sqlite3', options: { sqlJsDatabase: createMemoryDatabase().native } })
  const db = root.grmDb
  await db.ready()
  const schema = await Bun.file(new URL('../../../../../backend-ts/migrations/host/sqlite/V20270165_100000__runtime_plugin_artifacts.sql', import.meta.url)).text()
  for (const statement of schema.split(';').filter(sql => sql.trim())) {
    await db.connection().query(statement)
  }
  let target = pack('1.9.0')
  let downloads = 0
  const fetcher: Download = async (url, options) => {
    expect(options.redirect).toBe('error')
    if (url.href === index.href) {
      return Response.json({ plugins: [target.row] })
    }
    downloads++
    return new Response(target.bytes)
  }
  const repository = new ArtifactRepository(db)
  let market = new ExternalMarket(root, repository, index, fetcher)
  const running = () => (root.get('test:release' as never) as { version: string } | undefined)?.version
  try {
    await market.start(20)
    await market.check()
    expect(downloads).toBe(0)
    await market.change(id, 'install')
    expect(running()).toBe('1.9.0')
    await market.check()
    expect(downloads).toBe(1)
    target = pack('1.10.0')
    for (let tick = 0; tick < 100 && running() !== '1.10.0'; tick++) {
      await Bun.sleep(10)
    }
    expect(running()).toBe('1.10.0')
    expect(market.frontend(id, target.row.sha256)).toContain('1.10.0')
    await market.stop()
    market = new ExternalMarket(root, repository, index, fetcher)
    await market.start()
    target = pack('2.0.0', true)
    await market.check()
    expect(running()).toBe('1.10.0')
    expect((await repository.list())[0]?.version).toBe('1.10.0')
    await market.stop()
    expect(running()).toBeUndefined()
    market = new ExternalMarket(root, repository, index, fetcher)
    await market.start()
    expect(running()).toBe('1.10.0')
    expect(downloads).toBe(3)
    await market.change(id, 'disable')
    target = pack('2.1.0')
    await market.check()
    expect(running()).toBeUndefined()
    expect((await repository.list())[0]).toMatchObject({ version: '2.1.0', enabled: 0 })
    await market.change(id, 'uninstall')
    target = pack('3.0.0')
    await market.check()
    expect(downloads).toBe(4)
    expect(await repository.list()).toEqual([])
  } finally {
    await market.stop()
    await dbFiber.dispose()
  }
})
