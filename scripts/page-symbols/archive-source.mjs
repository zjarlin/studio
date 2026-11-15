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

// 已登记源码发生漂移或被验收后删除时，只从逐字校验过的原始归档恢复。
function readArchivedSource(output, manifest, record, file, binary) {
  const entry = manifest.entries.find((entry) => entry.files.some((source) => source.path === file))
  const archivePath = entry && [path.join(output, entry.package), path.join(path.dirname(output), entry.package)].find(fs.existsSync)
  if (!archivePath) { throw new Error(`原稿已变化或删除且缺少归档：${file}`) }
  const sourcePackage = JSON.parse(fs.readFileSync(archivePath, 'utf8'))
  const archived = Array.isArray(sourcePackage?.files) ? sourcePackage.files.find((source) => source?.path === file) : undefined
  if (!archived || typeof archived.content !== 'string' || (binary ? archived.encoding !== 'base64' : archived.encoding)) {
    throw new Error(`原稿归档格式无效：${file}`)
  }
  const content = binary ? Buffer.from(archived.content, 'base64') : archived.content
  if (binary && content.toString('base64') !== archived.content) { throw new Error(`原稿归档格式无效：${file}`) }
  if (hash(content) !== record.sha256) { throw new Error(`原稿归档hash不匹配：${file}`) }
  return { content: archived.content, restored: true, archive: path.relative(output, archivePath), ...(binary ? { encoding: 'base64' } : {}) }
}

// 显式覆盖稿必须继续存在且hash匹配，不能静默回退到旧基线。
export function createArchiveReader(root, output, manifest) {
  const records = new Map(manifest.sources.map((source) => [source.path, source]))
  const overrides = loadOverrides(output, records)
  const cache = new Map()
  return (file, { binary = false } = {}) => {
    const cacheKey = `${binary}:${file}`
    if (cache.has(cacheKey)) { return cache.get(cacheKey) }
    if (!binary && /\.(?:png|gif|jpe?g|webp|ico|woff2?|ttf|pdf)$/i.test(file)) { throw new Error(`binary-asset-provider-required:${file}`) }
    const record = records.get(file)
    const override = overrides.get(file)
    let actual
    try {
      actual = fs.readFileSync(path.join(root, file), binary ? undefined : 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT' || !record || override) { throw error }
      const result = readArchivedSource(output, manifest, record, file, binary)
      cache.set(cacheKey, result)
      return result
    }
    const actualHash = hash(actual)
    if (override && actualHash !== override.sha256) { throw new Error(`源码覆盖hash不匹配：${file}`) }
    if (override || !record || actualHash === record.sha256) {
      const result = { content: binary ? actual.toString('base64') : actual, restored: false, ...(binary ? { encoding: 'base64' } : {}) }
      if (override) { result.override = true }
      cache.set(cacheKey, result)
      return result
    }
    const result = readArchivedSource(output, manifest, record, file, binary)
    cache.set(cacheKey, result)
    return result
  }
}
