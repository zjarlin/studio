import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
import { z } from 'zod'
import { compareStable } from '@zjarlin/plugin-market/shared'

export const pluginId = z.string().max(128).regex(/^std-plugin-[a-z0-9]+(?:-[a-z0-9]+)*$/)
const version = z.string().max(64).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
const release = z.object({
  id: pluginId, version, sha256: z.string().regex(/^[a-f0-9]{64}$/),
  path: z.string().max(512).regex(/^[a-zA-Z0-9_./-]+\.stdplug$/),
  name: z.string().max(128).optional(), description: z.string().max(1024).optional(),
})
const manifestSchema = z.object({
  schemaVersion: z.literal(1), hostApi: z.literal(1), id: pluginId, version,
  name: z.string().min(1).max(128), description: z.string().max(1024).optional(),
  publisher: z.string().min(1).max(128),
  requires: z.array(pluginId).max(64).default([]), optional: z.array(pluginId).max(64).default([]),
  entry: z.strictObject({
    backend: z.string().regex(/^backend\/[\w./-]+\.mjs$/).optional(),
    frontend: z.string().regex(/^frontend\/[\w./-]+\.mjs$/).optional(),
  }),
}).passthrough()

export type Release = z.infer<typeof release>
export type Manifest = z.infer<typeof manifestSchema>
export type Download = (url: URL, options: RequestInit) => Promise<Response>
const archiveLimit = 16 * 1024 * 1024

async function download(url: URL, limit: number, fetcher: Download) {
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('市场只接受无凭据的 HTTPS 地址')
  }
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!response.ok || !response.body || response.redirected) {
    throw new Error(`市场下载失败：${response.status}`)
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      return Buffer.concat(chunks)
    }
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error('市场响应超过大小限制')
    }
    chunks.push(value)
  }
}

function artifactUrl(index: URL, path: string) {
  if (path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('制品路径必须是索引目录下的相对路径')
  }
  const url = new URL(path, index)
  if (url.origin !== index.origin) {
    throw new Error('制品来源不匹配')
  }
  return url
}

export async function readIndex(index: URL, fetcher: Download) {
  const bytes = await download(index, 1024 * 1024, fetcher)
  const { plugins } = z.object({ plugins: z.array(z.unknown()).max(4096) }).parse(JSON.parse(bytes.toString()))
  const latest = new Map<string, Release>()
  const hashes = new Map<string, string>()
  for (const item of plugins) {
    const parsed = release.safeParse(item)
    if (!parsed.success && z.object({ version: z.string().regex(/^\d+\.\d+\.\d+-/) }).safeParse(item).success) {
      continue
    }
    const row = parsed.data ?? release.parse(item)
    artifactUrl(index, row.path)
    const key = `${row.id}@${row.version}`
    if (hashes.has(key) && hashes.get(key) !== row.sha256) {
      throw new Error(`同版本摘要冲突：${key}`)
    }
    hashes.set(key, row.sha256)
    const old = latest.get(row.id)
    if (!old || compareStable(row.version, old.version) > 0) {
      latest.set(row.id, row)
    }
  }
  return latest
}

export async function fetchArtifact(index: URL, target: Release, fetcher: Download) {
  const source = artifactUrl(index, target.path)
  const bytes = await download(source, archiveLimit, fetcher)
  return verifyArtifact(bytes, target, source.href)
}

export function verifyArtifact(bytes: Buffer, target: Pick<Release, 'id' | 'version' | 'sha256'>, source: string) {
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (bytes.length > archiveLimit || sha256 !== target.sha256) {
    throw new Error(`制品大小或摘要校验失败：${target.id}`)
  }
  const names = new Set<string>()
  let expanded = 0
  const files = unzipSync(bytes, { filter(file) {
    const name = file.name
    expanded += file.originalSize
    if (expanded > 32 * 1024 * 1024 || names.size >= 256 || names.has(name) || name.length > 256
      || !/^[\w./-]+$/.test(name) || name.replace(/\/$/, '').split('/').some(part => !part || part === '..' || part === '.')
      || name.startsWith('migrations/') || /\.sql$/i.test(name)) {
      throw new Error(`制品包含不支持的文件或超限：${name}`)
    }
    names.add(name)
    return !name.endsWith('/')
  } })
  const raw = files['manifest.json']
  if (!raw || raw.length > 65536) {
    throw new Error('制品缺少有效的 manifest.json')
  }
  const manifest = manifestSchema.parse(JSON.parse(Buffer.from(raw).toString()))
  const { backend, frontend } = manifest.entry
  if (manifest.id !== target.id || manifest.version !== target.version || manifest.builtIn !== undefined
    || manifest.hostManaged !== undefined || manifest.migrations !== undefined || (!backend && !frontend)
    || (backend && !files[backend]?.length) || (frontend && !files[frontend]?.length)) {
    throw new Error(`制品清单与索引或入口不匹配：${target.id}`)
  }
  return { manifest, sha256, source, bytes, files }
}

export type Artifact = ReturnType<typeof verifyArtifact>
