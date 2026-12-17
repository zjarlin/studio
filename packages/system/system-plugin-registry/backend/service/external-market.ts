import type { Context } from '@deepseek-ai/cordis'
import { createPluginEntry, type PluginEntry } from '@zjarlin/plugin-loader'
import { compareStable, installationOrder } from '@zjarlin/plugin-market/shared'
import { fetchArtifact, readIndex, type Artifact, type Download, type Release } from '../model/artifact.ts'
import type { ArtifactRepository } from './artifact-repository.ts'

export class ExternalMarket {
  private catalog = new Map<string, Release>()
  private readonly selected = new Map<string, Artifact>()
  private readonly active = new Map<string, PluginEntry | null>()
  private readonly disabled = new Set<string>()
  private readonly errors = new Map<string, string>()
  private tail = Promise.resolve()
  private closed = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly root: Context, private readonly db: ArtifactRepository,
    private readonly index: URL | undefined, private readonly fetcher: Download = fetch,
    private readonly safe = false) {}

  private enqueue(task: () => Promise<void>) {
    const result = this.tail.then(async () => {
      if (!this.closed) {
        await task()
      }
    })
    this.tail = result.catch(error => console.error('外部插件任务失败', error))
    return result
  }

  async start(interval?: number) {
    for (const row of await this.db.list()) {
      try {
        const artifact = await this.db.read(row.id, row.version, row.sha256)
        if (!artifact) {
          throw new Error('本地制品缺失')
        }
        this.selected.set(row.id, artifact)
        if (!row.enabled) {
          this.disabled.add(row.id)
        }
      } catch (error) {
        this.errors.set(row.id, String(error))
      }
    }
    if (this.safe) {
      return
    }
    for (const id of this.selected.keys()) {
      if (!this.disabled.has(id)) {
        await this.attempt(id)
      }
    }
    if (this.index && interval) {
      const poll = async () => {
        try {
          await this.check()
        } catch (error) {
          this.errors.set('index', String(error))
        }
        if (!this.closed) {
          this.timer = setTimeout(poll, interval)
        }
      }
      void poll()
    }
  }

  async stop() {
    this.closed = true
    clearTimeout(this.timer)
    await this.tail
    for (const entry of [...this.active.values()].reverse()) {
      await entry?.dispose()
    }
    this.active.clear()
  }

  check() {
    return this.enqueue(async () => {
      if (!this.index || this.safe) {
        return
      }
      this.catalog = await readIndex(this.index, this.fetcher)
      this.errors.delete('index')
      for (const id of [...this.selected.keys()]) {
        await this.attempt(id)
      }
    })
  }

  private async attempt(id: string) {
    try {
      await this.install(id, !this.disabled.has(id))
    } catch (error) {
      this.errors.set(id, String(error))
      console.error(`插件 ${id} 恢复或更新失败`, error)
    }
  }

  change(id: string, action: 'install' | 'disable' | 'uninstall') {
    return this.enqueue(async () => {
      if (action === 'install') {
        if (this.safe) {
          throw new Error('安全模式禁止安装')
        }
        if (this.index && !this.disabled.has(id)) {
          this.catalog = await readIndex(this.index, this.fetcher)
        }
        await this.install(id, true)
        return
      }
      const current = this.selected.get(id)
      if (!current) {
        throw new Error(`插件未安装：${id}`)
      }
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
        this.disabled.delete(id)
      }
      await this.active.get(id)?.dispose()
      this.active.delete(id)
      this.errors.delete(id)
    })
  }

  private async candidate(id: string) {
    const current = this.selected.get(id)
    const target = this.catalog.get(id)
    if (current && target && current.sha256 === target.sha256 && current.manifest.version !== target.version) {
      throw new Error(`索引版本与制品摘要不匹配：${id}`)
    }
    if (current && (!target || compareStable(current.manifest.version, target.version) > 0 || current.sha256 === target.sha256)) {
      return current
    }
    if (!target || !this.index) {
      throw new Error(`找不到插件正式版：${id}`)
    }
    const saved = await this.db.read(id, target.version, target.sha256)
    if (saved) {
      return saved
    }
    const artifact = await fetchArtifact(this.index, target, this.fetcher)
    await this.db.save(artifact)
    return artifact
  }

  private async install(id: string, enabled: boolean) {
    const plan = new Map<string, Artifact>()
    const needed = new Set([id])
    for (const key of needed) {
      if (key !== id && this.disabled.has(key)) {
        throw new Error(`依赖已停用：${key}`)
      }
      const candidate = await this.candidate(key)
      plan.set(key, candidate)
      if (enabled) {
        candidate.manifest.requires.forEach(dep => needed.add(dep))
      }
    }
    if (!enabled) {
      const candidate = plan.get(id)!
      if (candidate !== this.selected.get(id)) {
        await this.db.select(candidate, false)
        this.selected.set(id, candidate)
      }
      this.errors.delete(id)
      return
    }
    const manifests = new Map([...plan].map(([key, item]) => [key, item.manifest]))
    for (const key of installationOrder(id, manifests)) {
      await this.activate(plan.get(key)!)
      this.errors.delete(key)
    }
  }

  private async mount(artifact: Artifact) {
    const { id, entry } = artifact.manifest
    if (!entry.backend) {
      return null
    }
    const source = Buffer.from(artifact.files[entry.backend]!).toString('base64')
    const runtime = createPluginEntry(this.root, {
      id,
      load: async () => (await import(`data:text/javascript;base64,${source}`)).default,
    })
    if (await runtime.whenReady() !== 'active') {
      const reason = runtime.error ?? new Error(`插件未激活：${id}`)
      await runtime.dispose()
      throw reason
    }
    return runtime
  }

  private async activate(candidate: Artifact) {
    const { id } = candidate.manifest
    const old = this.selected.get(id)
    const running = this.active.has(id)
    if (old === candidate && running && (this.active.get(id)?.phase ?? 'active') === 'active') {
      return
    }
    await this.active.get(id)?.dispose()
    this.active.delete(id)
    let next: PluginEntry | null = null
    try {
      next = await this.mount(candidate)
      if (old !== candidate || this.disabled.has(id)) {
        await this.db.select(candidate, true)
      }
      this.active.set(id, next)
      this.selected.set(id, candidate)
      this.disabled.delete(id)
    } catch (error) {
      await next?.dispose()
      if (running && old) {
        this.active.set(id, await this.mount(old))
      }
      throw error
    }
  }

  list(admin: boolean) {
    const ids = admin ? new Set([...this.catalog.keys(), ...this.selected.keys()]) : this.active.keys()
    return [...ids].map(id => {
      const current = this.selected.get(id)
      const info = current?.manifest ?? this.catalog.get(id)!
      return { id, name: info.name ?? id, description: info.description ?? '', version: info.version,
        installed: !!current, active: this.active.has(id), sha256: current?.sha256,
        frontend: !!current?.manifest.entry.frontend, error: admin ? this.errors.get(id) : undefined,
        ...(current === undefined ? {} : { requires: current.manifest.requires, optional: current.manifest.optional }) }
    })
  }

  frontend(id: string, digest: string) {
    const item = this.selected.get(id)
    const path = item?.manifest.entry.frontend
    if (!item || !path || !this.active.has(id) || item.sha256 !== digest) {
      throw new Error('插件前端版本未激活')
    }
    return Buffer.from(item.files[path]!).toString()
  }
}
