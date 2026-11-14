import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

// 调整宿主核心时不重新定义405基线；发生漂移则读取逐字校验过的原始归档。
export function createArchiveReader(root, output, manifest) {
  const records = new Map(manifest.sources.map((source) => [source.path, source]))
  const cache = new Map()
  return (file, { binary = false } = {}) => {
    const cacheKey = `${binary}:${file}`
    if (cache.has(cacheKey)) { return cache.get(cacheKey) }
    if (!binary && /\.(?:png|gif|jpe?g|webp|ico|woff2?|ttf|pdf)$/i.test(file)) { throw new Error(`binary-asset-provider-required:${file}`) }
    const record = records.get(file)
    const actual = fs.readFileSync(path.join(root, file), binary ? undefined : 'utf8')
    const digest = (value) => crypto.createHash('sha256').update(value).digest('hex')
    if (!record || digest(actual) === record.sha256) {
      const result = { content: binary ? actual.toString('base64') : actual, restored: false, ...(binary ? { encoding: 'base64' } : {}) }
      cache.set(cacheKey, result)
      return result
    }
    const entry = manifest.entries.find((entry) => entry.files.some((source) => source.path === file))
    const archivePath = entry && [path.join(output, entry.package), path.join(path.dirname(output), entry.package)].find(fs.existsSync)
    if (!archivePath) { throw new Error(`原稿已变化且缺少归档：${file}`) }
    const archived = JSON.parse(fs.readFileSync(archivePath, 'utf8')).files.find((source) => source.path === file)
    if (!archived || (binary ? archived.encoding !== 'base64' : archived.encoding) || digest(binary ? Buffer.from(archived.content, 'base64') : archived.content) !== record.sha256) { throw new Error(`原稿归档hash不匹配：${file}`) }
    const result = { content: archived.content, restored: true, archive: path.relative(output, archivePath), ...(binary ? { encoding: 'base64' } : {}) }
    cache.set(cacheKey, result)
    return result
  }
}
