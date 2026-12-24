import { markRaw, reactive } from 'vue'
import type { PageAgentTool } from '../registry'
import type { PageAgentLocalAttachment } from '../attachments'
import { generateSplatFromImage, type SplatQuality } from './generate.ts'
import { isSplatAttachment, splatFormatOf, type SplatFormat } from './formats.ts'

export interface SplatSource {
  kind: 'bytes' | 'url'
  name: string
  fileType?: SplatFormat
  bytes?: ArrayBuffer
  url?: string
}

export interface SplatStats {
  count: number
  size: [number, number, number]
  center: [number, number, number]
}

export interface SplatViewerState {
  open: boolean
  loading: boolean
  error: string
  title: string
  status: string
  autoRotate: boolean
  source: SplatSource | null
  stats: SplatStats | null
}

export interface SplatControlOptions {
  attachments: () => readonly PageAgentLocalAttachment[]
  /** 读取查看器当前渲染画面的 PNG data URL；页面助手里由 SplatViewer 的 captureSnapshot 提供。 */
  capture?: () => string | null
}

/** 最近生成的 3DGS 渲染快照：挂在 globalThis 上跨插件共享（图元工坊页面工具按 splatId 读取）。 */
export interface SplatSnapshot {
  id: string
  name: string
  png: string
  /** 主体抠图后生成的高斯 PLY，供页面助手保存成 3DGS 图元时上传模型资产。 */
  ply: ArrayBuffer
  gaussians: number
  createdAt: number
}

declare global {
  // eslint-disable-next-line no-var
  var __stdPageAgentSplats: Map<string, SplatSnapshot> | undefined
}

function snapshotStore(): Map<string, SplatSnapshot> {
  const store = (globalThis.__stdPageAgentSplats ??= new Map())
  if (store.size > 16) {
    const oldest = [...store.values()].sort((a, b) => a.createdAt - b.createdAt)[0]
    if (oldest) store.delete(oldest.id)
  }
  return store
}

function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve()
  const { promise, resolve } = Promise.withResolvers<void>()
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  return promise
}

interface ToolArgs {
  attachmentId?: string
  name?: string
  url?: string
  title?: string
  autoRotate?: boolean
  quality?: SplatQuality
}

const viewSchema = {
  type: 'object',
  properties: {
    attachmentId: { type: 'string', description: '附件 id；与 name 二选一' },
    name: { type: 'string', description: '附件文件名' },
    url: { type: 'string', description: '可公开访问的 http(s) 高斯溅射地址' },
    title: { type: 'string' },
    autoRotate: { type: 'boolean' },
  },
  additionalProperties: false,
} as const

const generateSchema = {
  type: 'object',
  properties: {
    attachmentId: { type: 'string', description: '图片附件 id；省略时使用最近上传的图片' },
    name: { type: 'string', description: '图片文件名' },
    url: { type: 'string', description: '图片 http(s) 地址' },
    quality: { type: 'string', enum: ['fast', 'balanced', 'high'] },
  },
  additionalProperties: false,
} as const

export function createSplatControl(options: SplatControlOptions) {
  const state = reactive<SplatViewerState>({
    open: false,
    loading: false,
    error: '',
    title: '',
    status: '',
    autoRotate: false,
    source: null,
    stats: null,
  })

  function findAttachment(args: ToolArgs, predicate: (attachment: PageAgentLocalAttachment) => boolean) {
    const list = options.attachments()
    const byId = args.attachmentId
      ? list.find((attachment) => attachment.id === args.attachmentId || attachment.name === args.attachmentId)
      : undefined
    if (byId) return byId
    const byName = args.name ? list.find((attachment) => attachment.name === args.name) : undefined
    if (byName) return byName
    return [...list].reverse().find(predicate)
  }

  function openSource(source: SplatSource, title = source.name) {
    state.open = true
    state.loading = true
    state.error = ''
    state.title = title || source.name || '高斯溅射'
    state.status = '加载高斯溅射…'
    state.stats = null
    state.source = markRaw(source)
  }

  function close() {
    state.open = false
    state.loading = false
    state.error = ''
    state.status = ''
    state.source = null
    state.stats = null
  }

  function markLoaded(stats: SplatStats) {
    state.loading = false
    state.status = ''
    state.stats = markRaw(stats)
  }

  function markError(message: string) {
    state.loading = false
    state.status = ''
    state.error = message
  }

  /** 工具调用等查看器真正解析完再回复模型，避免只返回「窗口打开了」。 */
  function waitForLoad(timeout = 30_000): Promise<SplatStats> {
    if (state.stats) return Promise.resolve(state.stats)
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const timer = setInterval(() => {
        if (state.stats) {
          clearInterval(timer)
          resolve(state.stats)
          return
        }
        if (state.error) {
          clearInterval(timer)
          reject(new Error(state.error))
          return
        }
        if (Date.now() - started > timeout) {
          clearInterval(timer)
          reject(new Error('高斯溅射加载超时'))
        }
      }, 120)
    })
  }

  async function openAttachment(attachment: PageAgentLocalAttachment, title?: string) {
    const fileType = splatFormatOf(attachment.name)
    if (!fileType) throw new Error(`不是高斯溅射文件：${attachment.name}`)
    const bytes = await attachment.rawFile.arrayBuffer()
    openSource({ kind: 'bytes', name: attachment.name, fileType, bytes }, title || attachment.name)
    return { name: attachment.name, format: fileType }
  }

  function openUrl(value: string, title?: string) {
    let url: URL
    try {
      url = new URL(value, typeof document === 'undefined' ? 'http://localhost/' : document.baseURI)
    } catch {
      throw new Error('高斯溅射地址无效')
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('只允许打开 http(s) 高斯溅射地址')
    }
    const name = title || url.pathname.split('/').pop() || 'splat'
    openSource({ kind: 'url', name, url: url.href, fileType: splatFormatOf(name) }, name)
    return { name, url: url.href }
  }

  function download() {
    const source = state.source
    if (!source) return
    if (source.kind === 'url' && source.url) {
      window.open(source.url, '_blank', 'noopener,noreferrer')
      return
    }
    if (source.kind !== 'bytes' || !source.bytes) return
    const url = URL.createObjectURL(new Blob([source.bytes], { type: 'application/octet-stream' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = source.name || 'splat.ply'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const viewTool: PageAgentTool = {
    name: 'view_gaussian_splat',
    description:
      '在页面助手里打开 3D 高斯溅射查看器。用户上传 .ply/.splat/.ksplat/.spz 后，优先按 attachmentId 或文件名打开；也可以传 http(s) URL。',
    parameters: viewSchema,
    execute: async (raw) => {
      const args = (raw ?? {}) as ToolArgs
      if (args.url) {
        state.autoRotate = args.autoRotate === true
        const opened = openUrl(args.url, args.title)
        const stats = typeof window === 'undefined' ? undefined : await waitForLoad()
        return { ok: true, ...opened, ...(stats ? { gaussians: stats.count, size: stats.size } : {}), message: '查看器已打开' }
      }
      const attachment = findAttachment(args, (item) => isSplatAttachment(item))
      if (!attachment) throw new Error('没有找到高斯溅射附件；请先上传 .ply/.splat/.ksplat/.spz 文件')
      const opened = await openAttachment(attachment, args.title)
      state.autoRotate = args.autoRotate === true
      const stats = typeof window === 'undefined' ? undefined : await waitForLoad()
      return { ok: true, ...opened, ...(stats ? { gaussians: stats.count, size: stats.size } : {}), message: '查看器已打开' }
    },
  }

  const generateTool: PageAgentTool = {
    name: 'generate_gaussian_splat_from_image',
    description:
      '用户给一张图片并要求重建/高斯泼溅/3DGS 时调用：先从单张图片抠出主体（U2Netp），再用 Depth Anything V2 生成主体的可旋转高斯溅射 .ply，并在页面助手里打开。' +
      '这是单图 2.5D 深度反投影，不是多视角 3DGS 训练；回复必须说明这一点并让用户在查看器中拖动查看，不要声称已完成真实环绕重建；需要真实环绕视角时应使用外部多图重建。',
    parameters: generateSchema,
    execute: async (raw) => {
      const args = (raw ?? {}) as ToolArgs
      const quality: SplatQuality = args.quality === 'fast' || args.quality === 'high' ? args.quality : 'balanced'
      const attachment = args.url ? undefined : findAttachment(args, (item) => item.kind === 'image')
      if (!attachment && !args.url) throw new Error('没有找到图片附件；请先上传一张图片')
      state.open = true
      state.loading = true
      state.error = ''
      state.title = attachment?.name || args.url?.split('/').pop() || '单图高斯溅射'
      state.status = '准备深度模型…'
      state.stats = null
      state.source = null
      try {
        const generated = await generateSplatFromImage(
          attachment?.rawFile ?? args.url!,
          quality,
          (message) => { state.status = message },
        )
        openSource({ kind: 'bytes', name: generated.name, fileType: 'ply', bytes: generated.bytes }, generated.name)
        const splatId = `splat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        if (typeof window !== 'undefined') {
          try {
            await waitForLoad()
            await nextFrame()
            // 等第一帧真正画出来再截：loaded 事件在首帧渲染之前发出。
            await new Promise((resolve) => setTimeout(resolve, 250))
            const png = options.capture?.()
            if (png) snapshotStore().set(splatId, { id: splatId, name: generated.name, png, ply: generated.bytes, gaussians: generated.count, createdAt: Date.now() })
          } catch {
            // 快照失败不影响查看结果；没有 splatId 时图元工坊工具会报错说明。
          }
        }
        return {
          ok: true,
          splatId,
          name: generated.name,
          gaussians: generated.count,
          quality,
          width: generated.width,
          height: generated.height,
          message: '已生成并打开单图高斯溅射；这是 2.5D 深度反投影，不是多视角训练。需要把结果存成图元时，在图元工坊页调用 create_symbol_from_gaussian_splat 并传 splatId。',
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        markError(message)
        throw new Error(message)
      }
    },
  }

  return {
    state,
    openAttachment,
    openUrl,
    close,
    download,
    markLoaded,
    markError,
    agentTools: () => [viewTool, generateTool],
  }
}

export type SplatControl = ReturnType<typeof createSplatControl>
