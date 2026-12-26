#!/usr/bin/env bun
import { defineManifest } from './index.js'
import { createHash } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { unzipSync } from 'fflate'

async function deploy() {
  const { STD_STUDIO_URL, STD_STUDIO_PASSWORD } = process.env
  if (!STD_STUDIO_URL || !STD_STUDIO_PASSWORD) throw Error('请在 .env 配置 STD_STUDIO_URL 和 STD_STUDIO_PASSWORD')
  const url = URL.parse(STD_STUDIO_URL)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/') throw Error('目标必须是底座根地址')
  const manifest = defineManifest(await Bun.file('manifest.json').json())
  const { id, version } = manifest
  const file = Bun.file(`${id}-${version}.stdplug`)
  if (!file.size || file.size > 32 * 1024 ** 2) throw Error('制品不存在或过大，请先执行 bun make')
  const bytes = await file.bytes()
  const raw = unzipSync(bytes, {filter: f => f.name === 'manifest.json' && f.originalSize <= 65536})['manifest.json']
  if (!raw || JSON.stringify(JSON.parse(Buffer.from(raw))) !== JSON.stringify(manifest)) throw Error('清单已变化，请重新执行 bun make')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const headers = new Headers({origin:url.origin})
  async function post(path, body) {
    const response = await fetch(url.origin+'/api/'+path, {method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(120000)})
    if (!response.ok) throw Error(`${path} 失败 HTTP ${response.status}: ${String(await response.json().catch(()=>'' )).slice(0,200)}`)
    return response
  }
  const login = await post('login', STD_STUDIO_PASSWORD)
  const session = login.headers.get('set-cookie')?.split(';')[0]
  if (!session?.startsWith('studio=')) throw Error('底座未返回会话')
  headers.set('cookie',session)
  try {
    headers.set('x-artifact-sha256', sha256)
    const receipt = await (await post('upload',bytes)).json()
    if (receipt.sha256 !== sha256 || receipt.id !== id || receipt.version !== version) throw Error('底座入库回执不匹配')
    await unlink(`${id}-${version}.stdplug`)
    console.log(JSON.stringify({target:url.origin,id,version,sha256}))
  } finally {
    await post('logout','').catch(()=>{})
  }
}
deploy().catch(error => { console.error(error.message); process.exitCode = 1 })
