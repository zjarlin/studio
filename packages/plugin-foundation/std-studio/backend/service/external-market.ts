import type { Context } from '@deepseek-ai/cordis'
import { createPluginEntry, type PluginEntry } from '../entry/index.ts'
import { compareStable, installationOrder } from '../dependencies.ts'
import { type Artifact, type Release } from '../model/artifact.ts'
import { DEFAULT_RETAIN_VERSIONS, MAX_RETAIN_VERSIONS, type ArtifactRepository } from './artifact-repository.ts'
import type { PluginRoutes } from './routes.ts'

export class ExternalMarket {
  private readonly local = new Map<string, Release>()
  private readonly selected = new Map<string, Artifact>()
  private readonly autoUpdate = new Map<string, boolean>()
  private readonly active = new Map<string, PluginEntry | null>()
  /** 自动更新前已经下发给浏览器的前端制品；内容寻址分块仍需在其页面卸载前可读。 */
  private readonly retiredFrontends = new Map<string, Artifact>()
  private readonly disabled = new Set<string>()
  private readonly errors = new Map<string, string>()
  /** 每个插件保留的版本数；可在市场里配置，默认 3。 */
  private retain = DEFAULT_RETAIN_VERSIONS
  private tail = Promise.resolve()
  private closed = false
  private checkedAt: string | undefined

  constructor(private readonly root: Context, private readonly db: ArtifactRepository,
    private readonly safe = false, private readonly routes?:PluginRoutes) {}

  private enqueue(task: () => Promise<void>) {
    const result = this.tail.then(async () => {
      if (!this.closed) {
        await task()
      }
    })
    this.tail = result.catch(error => console.error('外部插件任务失败', error))
    return result
  }

  async start() {
    await this.db.initialize()
    this.retain = await this.db.retainVersions()
    // 旧库可能已经攒了几十个版本；启动时按当前设置清一次，下拉里只留最新 N 个。
    await this.db.pruneAll(this.retain)
    for (const row of await this.db.list()) {
      try {
        const artifact = await this.db.read(row.id, row.version, row.sha256)
        if (!artifact) {
          throw new Error('本地制品缺失')
        }
        this.selected.set(row.id, artifact)
        this.autoUpdate.set(row.id, row.autoUpdate)
        if (!row.enabled) {
          this.disabled.add(row.id)
        }
      } catch (error) {
        this.errors.set(row.id, String(error))
      }
    }
    // 先按生效指针恢复，不能让曾经启动失败的上传包阻断冷启动。
    for (const id of this.selected.keys()) {
      if (!this.safe && !this.disabled.has(id)) {
        await this.attempt(id)
      }
    }
    for (const row of await this.db.uploads()) {
      this.remember(row)
    }
    if (this.safe) return
    for (const [id, release] of this.local) {
      const current = this.selected.get(id)
      if (current && this.autoUpdate.get(id) !== false && compareStable(release.version, current.manifest.version) > 0) {
        await this.attempt(id)
      }
    }
  }

  async stop() {
    this.closed = true
    await this.tail
    for (const entry of [...this.active.values()].reverse()) {
      await entry?.dispose()
    }
    this.active.clear()
  }

  private remember(row: Release) {
    const old = this.local.get(row.id)
    if (!old || compareStable(row.version, old.version) > 0) {
      this.local.set(row.id, row)
    }
  }

  async upload(bytes: Buffer) {
    let receipt: Pick<Release,'id'|'version'|'sha256'> | undefined
    await this.enqueue(async () => {
      if (this.safe) throw new Error('安全模式禁止上传')
      const release = await this.db.upload(bytes)
      const {id,version,sha256} = release
      this.remember(release)
      await this.db.prune(id, this.retain, [sha256])
      for (const key of new Set([id,...this.errors.keys()])) {
        if (this.selected.has(key)) await this.attempt(key)
      }
      if (this.errors.has(id)) throw Error('已入库，激活失败：'+this.errors.get(id))
      receipt = {id,version,sha256}
    })
    return receipt
  }

  retainVersions() {
    return this.retain
  }

  /** 调整「每个插件保留的版本数」，并立即按新值清理。 */
  setRetain(value: number) {
    return this.enqueue(async () => {
      if (this.safe) throw new Error('安全模式禁止更改市场设置')
      const next = Math.trunc(value)
      if (!Number.isInteger(next) || next < 1 || next > MAX_RETAIN_VERSIONS) {
        throw new Error(`保留版本数必须是 1 到 ${MAX_RETAIN_VERSIONS} 的整数`)
      }
      this.retain = next
      await this.db.setRetainVersions(next)
      await this.db.pruneAll(next)
    })
  }

  check() {
    return this.enqueue(async () => {
      if (this.safe) return
      for (const row of await this.db.uploads()) this.remember(row)
      for (const id of this.selected.keys()) await this.attempt(id)
      this.checkedAt = new Date().toISOString()
    })
  }

  status() {
    return { checkedAt: this.checkedAt, safe: this.safe, online: false }
  }

  private async attempt(id: string) {
    try {
      await this.install(id, !this.disabled.has(id))
    } catch (error) {
      this.errors.set(id, String(error))
      console.error(`插件 ${id} 恢复或更新失败`, error)
    }
  }

  // 打开时立即切到本库最新版；关闭时固定当前制品，不升级。
  setAutoUpdate(id: string, enabled: boolean) {
    return this.enqueue(async () => {
      if (!this.selected.has(id)) throw new Error('插件未安装，无法设置自动更新')
      if (this.safe) throw new Error('安全模式禁止更改自动更新')
      await this.install(id, !this.disabled.has(id), { autoUpdate: enabled })
    })
  }

  change(id: string, action: 'install' | 'disable' | 'uninstall', options: { version?: string; sha256?: string } = {}) {
    return this.enqueue(async () => {
      if (action === 'install') {
        if (this.safe) {
          throw new Error('安全模式禁止安装')
        }
        await this.install(id, true, options)
        return
      }
      const current = this.selected.get(id)
      if (!current) return
      for (const [key, item] of this.selected) {
        if (!this.disabled.has(key) && item.manifest.requires.includes(id)) {
          throw new Error(`请先停用依赖方：${key}`)
        }
      }
      if (action === 'disable') {
        await this.db.select(current, false)
        this.disabled.add(id)
      } else {
        await this.db.remove(id)
        this.selected.delete(id)
        this.autoUpdate.delete(id)
        this.disabled.delete(id)
      }
      await this.active.get(id)?.dispose()
      this.active.delete(id)
      for (const key of this.retiredFrontends.keys()) {
        if (key.startsWith(`${id}\u0000`)) this.retiredFrontends.delete(key)
      }
      this.errors.delete(id)
    })
  }

  private async candidate(id: string, requested: { version?: string; sha256?: string; autoUpdate?: boolean } = {}) {
    if (requested.version) {
      const ref = await this.db.find(id, requested.version, requested.sha256)
      if (!ref) throw new Error(`找不到指定版本：${id}@${requested.version}`)
      const saved = await this.db.read(ref.id, ref.version, ref.sha256)
      if (saved) return saved
      throw new Error(`本地制品缺失：${id}@${requested.version}`)
    }
    const current = this.selected.get(id)
    const target = this.local.get(id)
    if (current && target && current.sha256 === target.sha256 && current.manifest.version !== target.version) {
      throw new Error(`索引版本与制品摘要不匹配：${id}`)
    }
    // 显式关闭，或未指定且安装记录已固定时，留在当前制品，不因本库有更新而升级。
    const pinned = requested.autoUpdate === false || (requested.autoUpdate === undefined && this.autoUpdate.get(id) === false)
    if (current && (pinned || !target || compareStable(current.manifest.version, target.version) > 0 || current.sha256 === target.sha256)) {
      return current
    }
    if (!target) {
      throw new Error(`找不到插件正式版：${id}`)
    }
    const saved = await this.db.read(id, target.version, target.sha256)
    if (saved) {
      return saved
    }
    throw new Error(`本地制品缺失：${id}`)
  }

  private async install(
    id: string,
    enabled: boolean,
    requested: { version?: string; sha256?: string; autoUpdate?: boolean } = {},
  ) {
    const current = this.selected.get(id)
    const primaryAutoUpdate = requested.autoUpdate !== undefined
      ? requested.autoUpdate
      : requested.version !== undefined
        ? false
        : current ? (this.autoUpdate.get(id) ?? true) : true
    const plan = new Map<string, { artifact: Artifact; autoUpdate: boolean }>()
    const needed = new Set([id])
    for (const key of needed) {
      if (key !== id && this.disabled.has(key)) {
        throw new Error(`依赖已停用：${key}`)
      }
      const artifact = await this.candidate(key, key === id ? requested : {})
      plan.set(key, {
        artifact,
        autoUpdate: key === id ? primaryAutoUpdate : (this.autoUpdate.get(key) ?? true),
      })
      if (enabled) {
        artifact.manifest.requires.forEach(dep => needed.add(dep))
      }
    }
    if (!enabled) {
      const item = plan.get(id)!
      await this.db.select(item.artifact, false, item.autoUpdate)
      this.selected.set(id, item.artifact)
      this.autoUpdate.set(id, item.autoUpdate)
      this.errors.delete(id)
      return
    }
    const manifests = new Map([...plan].map(([key, item]) => [key, item.artifact.manifest]))
    for (const key of installationOrder(id, manifests)) {
      const item = plan.get(key)!
      await this.activate(item.artifact, item.autoUpdate)
      this.errors.delete(key)
    }
  }

  private async mount(artifact: Artifact) {
    const { id, entry } = artifact.manifest
    if (!entry.backend) {
      return null
    }
    const source = Buffer.from(artifact.files[entry.backend]!).toString('base64')
    const routes = this.routes
    const runtime = createPluginEntry(this.root, {
      id,
      // HTTP 路由与日志来源始终绑定制品身份；只有声明 scopedOperator 的制品才同时开放细分授权。
      scope: routes ? ctx => {
        let scoped = ctx.isolate('std:http')
        const scopedOperator = artifact.manifest.scopedOperator === true
        scoped.provide('std:http', {register:(path:string,handler:Parameters<PluginRoutes['register']>[1]) =>
          routes.register(path,handler,scopedOperator ? id : undefined,scopedOperator ? artifact.manifest.scopedActions : undefined,id)})
        const hostLog = this.root.get('std:operation-log') as {
          registerSource(owner:string, source:{title?:string;icon?:string;order?:number}):()=>void
          record(owner:string, principal:unknown, entry:unknown, request?:Request):Promise<void>|void
        } | undefined
        if (hostLog) {
          scoped = scoped.isolate('std:operation-log')
          scoped.provide('std:operation-log', {
            registerSource: (_owner:string, source:{title?:string;icon?:string;order?:number}) => hostLog.registerSource(id, source),
            record: (_owner:string, principal:unknown, entry:unknown, request?:Request) => hostLog.record(id, principal, entry, request),
          })
        }
        return scoped
      } : undefined,
      load: async () => (await import(`data:text/javascript;base64,${source}`)).default,
    })
    if (await runtime.whenReady() !== 'active') {
      const reason = runtime.error ?? new Error(`插件未激活：${id}`)
      await runtime.dispose()
      console.error(`插件 ${id} 装载失败`, reason)
      throw reason
    }
    return runtime
  }

  private sameArtifact(left: Artifact | undefined, right: Artifact | undefined): boolean {
    return !!left && !!right && left.sha256 === right.sha256 && left.manifest.version === right.manifest.version
  }

  private async activate(candidate: Artifact, autoUpdate: boolean) {
    const { id } = candidate.manifest
    const old = this.selected.get(id)
    const oldAutoUpdate = this.autoUpdate.get(id) ?? true
    if (old && old.sha256 !== candidate.sha256 && old.manifest.entry.frontend) {
      this.retiredFrontends.set(this.frontendKey(id, old.sha256), old)
    }
    const running = this.active.has(id)
    const same = this.sameArtifact(old, candidate)
    if (same && running && !this.disabled.has(id) && (this.active.get(id)?.phase ?? 'active') === 'active') {
      if (oldAutoUpdate !== autoUpdate) {
        await this.db.select(candidate, true, autoUpdate)
        this.autoUpdate.set(id, autoUpdate)
      }
      return
    }
    await this.active.get(id)?.dispose()
    this.active.delete(id)
    let next: PluginEntry | null = null
    try {
      next = await this.mount(candidate)
      if (!same || oldAutoUpdate !== autoUpdate || this.disabled.has(id) || running === false) {
        await this.db.select(candidate, true, autoUpdate)
      }
      this.active.set(id, next)
      this.selected.set(id, candidate)
      this.autoUpdate.set(id, autoUpdate)
      this.disabled.delete(id)
    } catch (error) {
      await next?.dispose()
      if (running && old) {
        this.active.set(id, await this.mount(old))
      }
      throw error
    }
  }

  async versions(id: string) {
    const rows = await this.db.versions(id)
    return rows.map(row => {
      const manifest = JSON.parse(row.manifest) as Artifact['manifest']
      return {
        version: row.version,
        sha256: row.sha256,
        source: row.source,
        installed: row.installed,
        active: row.installed && this.selected.get(id)?.sha256 === row.sha256 && this.active.has(id),
        autoUpdate: row.installed && row.autoUpdate,
        name: manifest.name ?? id,
        description: manifest.description ?? '',
      }
    }).sort((left, right) => compareStable(right.version, left.version))
  }

  operatorTargets() {
    return [...this.active.keys()].flatMap(id => {
      const manifest = this.selected.get(id)?.manifest
      if (!manifest?.scopedOperator || !manifest.entry.backend) { return [] }
      const actions = manifest.scopedActions ?? []
      return [{id,name:actions.length ? `${manifest.name} · 全部操作` : manifest.name},
        ...actions.map(action=>({id:`${id}:${action.code}`,name:`${manifest.name} · ${action.name}`}))]
    })
  }

  list(admin: boolean) {
    const ids = admin ? new Set([...this.local.keys(), ...this.selected.keys()]) : this.active.keys()
    return [...ids].map(id => {
      const current = this.selected.get(id)
      const local = this.local.get(id)
      const info = current?.manifest ?? local!
      return { id, name: info.name ?? id, description: info.description ?? '', version: info.version,
        icon: typeof info.icon === 'string' ? info.icon : undefined, requires: info.requires ?? [], optional: info.optional ?? [],
        enabled: !!current && !this.disabled.has(id),
        installed: !!current, active: this.active.has(id), sha256: current?.sha256,
        frontend: !!current?.manifest.entry.frontend, autoUpdate: this.autoUpdate.get(id) === true,
        error: admin ? this.errors.get(id) : undefined }
    })
  }

  private frontendKey(id: string, digest: string) {
    return `${id}\u0000${digest}`
  }

  private async frontendArtifact(id: string, digest: string): Promise<{ item: Artifact; path: string }> {
    const current = this.selected.get(id)
    const currentPath = current?.manifest.entry.frontend
    if (!current || !this.active.has(id)) throw new Error('插件前端版本未激活')
    if (currentPath && current.sha256 === digest) return { item: current, path: currentPath }
    const key = this.frontendKey(id, digest)
    const remembered = this.retiredFrontends.get(key)
    const rememberedPath = remembered?.manifest.entry.frontend
    if (remembered && rememberedPath) return { item: remembered, path: rememberedPath }
    // 页面可能还在加载升级前的内容寻址分包，甚至在服务重启后才懒加载；只对当前仍启用的插件
    // 放行历史摘要，停用/卸载后仍立刻拒绝。
    const reference = await this.db.findByDigest(id, digest)
    const artifact = reference && await this.db.read(id, reference.version, digest)
    const path = artifact?.manifest.entry.frontend
    if (!artifact || !path) throw new Error('插件前端版本未激活')
    this.retiredFrontends.set(key, artifact)
    return { item: artifact, path }
  }

  async frontend(id: string, digest: string) {
    const {item,path} = await this.frontendArtifact(id,digest)
    return Buffer.from(item.files[path]!).toString()
  }

  async asset(id: string, digest: string, name: string) {
    const {item} = await this.frontendArtifact(id,digest)
    const bytes = item.files[`assets/${name}`]
    if (!bytes || !/^[\w-]{1,128}\.(svg|glb|png|webp|jpg|woff2|wasm|js|css)$/.test(name)) {
      throw new Error('无效的插件资源')
    }
    return Uint8Array.from(bytes)
  }
}
