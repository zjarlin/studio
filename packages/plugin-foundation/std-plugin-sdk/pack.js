#!/usr/bin/env bun
import { readFile, realpath, writeFile, readdir, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { sep } from 'node:path'
import { zipSync } from 'fflate'
import { defineManifest } from './index.js'

const root = await realpath(process.argv[2] ?? '.')
async function read(path) {
  const file = await realpath(`${root}/${path}`)
  if (!file.startsWith(root + sep)) throw new Error('入口越界')
  const bytes = await readFile(file)
  if (!bytes.length) throw new Error(`空文件：${path}`)
  return bytes
}
const files = { 'manifest.json': await read('manifest.json') }
const { id, version, name, entry } = defineManifest(JSON.parse(files['manifest.json']))
if (process.argv.includes('--project')) {
  const pkg = await Bun.file('package.json').json()
  if (pkg.name !== id || pkg.version !== version) throw Error('package.json 与 manifest.json 的插件 ID 或版本不一致')
}
for (const path of Object.values(entry)) files[path] = await read(path)
const assets = await readdir(`${root}/assets`, {withFileTypes:true}).catch(error => {
  if (error.code === 'ENOENT') return []
  throw error
})
if (assets.length + Object.keys(files).length > 256) throw new Error('制品最多包含 256 个文件')
for (const item of assets.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
  if (!item.isFile() || !/^[\w-]{1,128}\.(svg|glb|png|webp|jpg|woff2|wasm|js|css)$/.test(item.name)) {
    throw new Error(`静态资源名称不合法：${item.name}`)
  }
  const path = `assets/${item.name}`
  files[path] = await read(path)
}
if (files['manifest.json'].length > 65536 || Object.values(files).reduce((sum, file) => sum + file.length, 0) > 96 * 1024 ** 2) {
  throw new Error('清单或展开大小超限')
}
const zip = zipSync(files, { mtime: new Date(2000, 0, 1) })
if (zip.length > 32 * 1024 ** 2) throw new Error('制品超过 32 MiB')
const path = `${id}-${version}.stdplug`
const temporary = `${path}.${crypto.randomUUID()}.tmp`
await writeFile(temporary, zip, { flag: 'wx' })
await rename(temporary, path)
console.log(JSON.stringify({ id, version, name, path, sha256: createHash('sha256').update(zip).digest('hex') }))
