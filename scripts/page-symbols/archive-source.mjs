import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')

// 切片目录通过显式源码覆盖清单接入已被独立验收的后续修改，不改写不可变基线。
function loadOverrides(output, records) {
  const file = path.join(output, 'source-overrides.json')
  if (!fs.existsSync(file)) { return new Map() }
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (value?.version !== 1 || !Array.isArray(value.sources)) { throw new Error('源码覆盖清单格式无效') }
  const overrides = new Map()
  for (const item of value.sources) {
    if (!item || typeof item.path !== 'string') { throw new Error(`源码覆盖路径未登记：${item?.path}`) }
    const normalized = path.posix.normalize(item.path)
    if (path.isAbsolute(item.path) || normalized === '..' || normalized.startsWith('../') || normalized !== item.path) {
      throw new Error(`源码覆盖路径不安全：${item.path}`)
    }
    if (!records.has(item.path) && item.newSource !== true) { throw new Error(`源码覆盖路径未登记：${item.path}`) }
    if (!/^[a-f0-9]{64}$/.test(item.sha256 ?? '')) { throw new Error(`源码覆盖hash无效：${item.path}`) }
    if (typeof item.reason !== 'string' || !item.reason.trim()) { throw new Error(`源码覆盖缺少理由：${item.path}`) }
    if (overrides.has(item.path)) { throw new Error(`源码覆盖重复：${item.path}`) }
    overrides.set(item.path, item)
  }
  return overrides
}

// 调整宿主核心时不重新定义405基线；发生漂移则读取逐字校验过的原始归档。
export function createArchiveReader(root, output, manifest) {
  const records = new Map(manifest.sources.map((source) => [source.path, source]))
  const overrides = loadOverrides(output, records)
  const cache = new Map()
  return (file, { binary = false } = {}) => {
    const cacheKey = `${binary}:${file}`
    if (cache.has(cacheKey)) { return cache.get(cacheKey) }
    if (!binary && /\.(?:png|gif|jpe?g|webp|ico|woff2?|ttf|pdf)$/i.test(file)) { throw new Error(`binary-asset-provider-required:${file}`) }
    const record = records.get(file)
    const actual = fs.readFileSync(path.join(root, file), binary ? undefined : 'utf8')
    const actualHash = hash(actual)
    const override = overrides.get(file)
    if (override && actualHash !== override.sha256) { throw new Error(`源码覆盖hash不匹配：${file}`) }
    if (override || !record || actualHash === record.sha256) {
      const result = { content: binary ? actual.toString('base64') : actual, restored: false, ...(binary ? { encoding: 'base64' } : {}) }
      if (override) { result.override = true }
      cache.set(cacheKey, result)
      return result
    }
    const entry = manifest.entries.find((entry) => entry.files.some((source) => source.path === file))
    const archivePath = entry && [path.join(output, entry.package), path.join(path.dirname(output), entry.package)].find(fs.existsSync)
    if (!archivePath) { throw new Error(`原稿已变化且缺少归档：${file}`) }
    const archived = JSON.parse(fs.readFileSync(archivePath, 'utf8')).files.find((source) => source.path === file)
    if (!archived || (binary ? archived.encoding !== 'base64' : archived.encoding) || hash(binary ? Buffer.from(archived.content, 'base64') : archived.content) !== record.sha256) { throw new Error(`原稿归档hash不匹配：${file}`) }
    const result = { content: archived.content, restored: true, archive: path.relative(output, archivePath), ...(binary ? { encoding: 'base64' } : {}) }
    cache.set(cacheKey, result)
    return result
  }
}
