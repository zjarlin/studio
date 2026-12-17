import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
import { z } from 'zod'

export const pluginId = z.string().max(128).regex(/^std-plugin-[a-z0-9]+(?:-[a-z0-9]+)*$/)
const actionCode = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/)
export const grantId = z.string().max(193).refine(value => {
  const [id,code,...extra] = value.split(':')
  return !extra.length && pluginId.safeParse(id).success && (code===undefined || actionCode.safeParse(code).success)
})
const requestKey = z.string().max(256).regex(/^(POST|PUT|PATCH|DELETE) (?!\/api\/plugins(?:\/|$))(?:\/[\w-]+)+$/)
const action = z.strictObject({code:actionCode,name:z.string().trim().min(1).max(64),requests:z.array(requestKey).min(1).max(128)})
const version = z.string().max(64).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
const manifestSchema = z.object({
  schemaVersion: z.literal(1), hostApi: z.literal(1), id: pluginId, version,
  name: z.string().min(1).max(128), description: z.string().max(1024).optional(),
  publisher: z.string().min(1).max(128),
  scopedOperator: z.boolean().optional(),
  scopedActions:z.array(action).min(1).max(64).optional(),
  requires: z.array(pluginId).max(64).default([]), optional: z.array(pluginId).max(64).default([]),
  entry: z.strictObject({
    backend: z.string().regex(/^backend\/[\w./-]+\.mjs$/).optional(),
    frontend: z.string().regex(/^frontend\/[\w./-]+\.mjs$/).optional(),
  }),
}).passthrough().refine(manifest => {
  const actions = manifest.scopedActions
  if (!actions) { return true }
  const keys = actions.flatMap(item=>item.requests)
  return !!manifest.scopedOperator && !!manifest.entry.backend && new Set(actions.map(item=>item.code)).size===actions.length &&
    new Set(keys).size===keys.length
},'操作授权需要后端入口和 scopedOperator，操作码与请求不能重复')

export type Release = Manifest & {sha256:string}
export type Manifest = z.infer<typeof manifestSchema>
export const archiveLimit = 32 * 1024 * 1024

export function verifyArtifact(bytes: Buffer, target: Pick<Release, 'id' | 'version' | 'sha256'> | undefined, source: string) {
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (bytes.length > archiveLimit || (target && sha256 !== target.sha256)) {
    throw new Error('制品大小或摘要校验失败')
  }
  const names = new Set<string>()
  let expanded = 0
  const files = unzipSync(bytes, { filter(file) {
    const name = file.name
    expanded += file.originalSize
    if (expanded > 96 * 1024 * 1024 || names.size >= 256 || names.has(name) || name.length > 256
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
  if ((target && (manifest.id !== target.id || manifest.version !== target.version)) || manifest.builtIn !== undefined
    || manifest.hostManaged !== undefined || manifest.migrations !== undefined || (!backend && !frontend)
    || (backend && !files[backend]?.length) || (frontend && !files[frontend]?.length)) {
    throw new Error(`制品清单与索引或入口不匹配：${manifest.id}`)
  }
  return { manifest, sha256, source, bytes, files }
}

export type Artifact = ReturnType<typeof verifyArtifact>
