import {
  PAGE_AGENT_ATTACHMENT_LIMITS,
  type PageAgentAttachment,
  type PageAgentAttachmentKind,
} from '../../../shared/page-agent-attachments.ts'

/** 浏览器本地附件保留原始 File，只在本次内存会话中用于上传，不进入持久化历史。 */
export interface PageAgentLocalAttachment extends PageAgentAttachment {
  readonly rawFile: File
}

export type PageAgentAttachmentErrorCode =
  | 'empty'
  | 'too-large'
  | 'unsupported-image'
  | 'image-too-large'
  | 'read-failed'
  | 'upload-failed'
  | 'screenshot-denied'
  | 'screenshot-unavailable'
  | 'screenshot-failed'

export class PageAgentAttachmentError extends Error {
  readonly code: PageAgentAttachmentErrorCode

  constructor(code: PageAgentAttachmentErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PageAgentAttachmentError'
    this.code = code
  }
}

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}
const SUPPORTED_IMAGE_TYPES = new Set(Object.values(IMAGE_MIME_BY_EXTENSION))
const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'jsonl',
  'csv',
  'tsv',
  'xml',
  'yaml',
  'yml',
  'log',
  'gltf',
])
const MAX_DIRECT_TEXT_BYTES = 64 * 1024
const MAX_GLB_JSON_BYTES = 4 * 1024 * 1024
const SCREENSHOT_MAX_EDGE = 2560

/** 从文件扩展名补充浏览器缺失的 MIME；输入文件本来已有 MIME 时保持原文。 */
export function attachmentMimeType(file: Pick<File, 'name' | 'type'>): string {
  const declared = file.type.trim().toLowerCase()
  if (declared !== '') return declared === 'image/jpg' ? 'image/jpeg' : declared
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return (
    IMAGE_MIME_BY_EXTENSION[extension] ??
    (extension === 'glb' ? 'model/gltf-binary' : 'application/octet-stream')
  )
}

/** 判断附件应按视觉输入还是普通文件引用处理。 */
export function attachmentKind(mimeType: string, name: string): PageAgentAttachmentKind {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  return mimeType.toLowerCase().startsWith('image/') || IMAGE_MIME_BY_EXTENSION[extension] ? 'image' : 'file'
}

/** 浏览器生成的本地标识只用于本次会话关联原始 File。 */
export function attachmentId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `attachment-${Date.now()}-${Math.random().toString(36).slice(2)}`
  )
}

/** 校验文件基础边界；错误直接抛出给交互层展示，不静默丢弃。 */
export function validateAttachmentFile(file: File, currentCount = 0): void {
  if (currentCount >= PAGE_AGENT_ATTACHMENT_LIMITS.count) {
    throw new PageAgentAttachmentError(
      'too-large',
      `一次最多添加 ${PAGE_AGENT_ATTACHMENT_LIMITS.count} 个附件`,
    )
  }
  if (file.size === 0) throw new PageAgentAttachmentError('empty', '不能添加空文件')
  if (file.size > PAGE_AGENT_ATTACHMENT_LIMITS.fileBytes) {
    throw new PageAgentAttachmentError('too-large', '单个附件不能超过 100 MiB')
  }
}

/** 读取附件元数据、图片内容以及文本/GLB 的模型可读摘要。 */
export async function createPageAgentAttachment(
  file: File,
  id = attachmentId(),
): Promise<PageAgentLocalAttachment> {
  validateAttachmentFile(file)
  const mimeType = attachmentMimeType(file)
  const kind = attachmentKind(mimeType, file.name)
  if (kind === 'image') {
    if (!SUPPORTED_IMAGE_TYPES.has(mimeType)) {
      throw new PageAgentAttachmentError('unsupported-image', '图片仅支持 PNG、JPEG、WebP 或 GIF')
    }
    const image = await normalizeImage(file, mimeType)
    return {
      id,
      name: image.name,
      mimeType: image.mimeType,
      size: image.blob.size,
      kind,
      dataUrl: image.dataUrl,
      rawFile:
        image.blob instanceof File
          ? image.blob
          : new File([image.blob], image.name, { type: image.mimeType }),
    }
  }
  const summary = await summarizeFile(file, mimeType)
  return {
    id,
    name: file.name,
    mimeType,
    size: file.size,
    kind,
    ...(summary ? { summary } : {}),
    rawFile: file,
  }
}

/** 将常见文本与 GLB 转为受长度限制的结构化摘要；其他二进制只保留文件引用。 */
export async function summarizeFile(
  file: File,
  mimeType = attachmentMimeType(file),
): Promise<string | undefined> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (extension === 'glb' || mimeType === 'model/gltf-binary') return summarizeGlb(file)
  if (extension === 'ply') return summarizePly(file)
  if (extension === 'splat' || extension === 'ksplat' || extension === 'spz') {
    return JSON.stringify({ type: 'gaussian-splat', format: extension, bytes: file.size }, null, 2)
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    TEXT_EXTENSIONS.has(extension)
  ) {
    const bytes = await file.slice(0, MAX_DIRECT_TEXT_BYTES).arrayBuffer()
    const text = new TextDecoder().decode(bytes)
    const truncated = file.size > bytes.byteLength || text.length > PAGE_AGENT_ATTACHMENT_LIMITS.summaryChars
    const content = text.slice(0, PAGE_AGENT_ATTACHMENT_LIMITS.summaryChars)
    return JSON.stringify({ type: 'text', truncated, content }, null, 2)
  }
  return undefined
}

/** 只读 PLY 文本头，识别 3DGS 文件并取出高斯点数量；不把二进制顶点送进模型上下文。 */
export async function summarizePly(file: File): Promise<string> {
  const bytes = await file.slice(0, 16 * 1024).arrayBuffer()
  const text = new TextDecoder().decode(bytes)
  const end = text.indexOf('end_header')
  const header = end >= 0 ? text.slice(0, end) : text
  const valid = header.trimStart().startsWith('ply')
  const count = /element\s+vertex\s+(\d+)/i.exec(header)
  const gaussian = /property\s+float\s+f_dc_0/i.test(header) && /property\s+float\s+opacity/i.test(header)
  return JSON.stringify({
    type: gaussian ? 'gaussian-splat' : 'ply',
    format: 'ply',
    valid,
    gaussians: count ? Number(count[1]) : undefined,
    headerComplete: end >= 0,
    bytes: file.size,
  }, null, 2)
}

/** 解析 GLB 头部与 JSON 块，避免把大体积网格和缓冲区送入模型上下文。 */
export async function summarizeGlb(file: File): Promise<string> {
  const headerBytes = await file.slice(0, 20).arrayBuffer()
  if (headerBytes.byteLength < 20) {
    return JSON.stringify({ type: 'glb', valid: false, reason: '文件头不完整' }, null, 2)
  }
  const view = new DataView(headerBytes)
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))
  const version = view.getUint32(4, true)
  const declaredLength = view.getUint32(8, true)
  const jsonLength = view.getUint32(12, true)
  const jsonType = view.getUint32(16, true)
  const glbChecks = {
    type: 'glb',
    valid: magic === 'glTF' && jsonType === 0x4e4f534a,
    version,
    declaredLength,
    actualLength: file.size,
  }
  if (!glbChecks.valid) {
    return JSON.stringify(
      {
        ...glbChecks,
        reason: magic !== 'glTF' ? '不是 GLB 文件头' : '首块不是 JSON',
      },
      null,
      2,
    )
  }
  if (jsonLength > MAX_GLB_JSON_BYTES) {
    return JSON.stringify({ ...glbChecks, jsonChunkBytes: jsonLength, jsonTruncated: true }, null, 2)
  }
  const jsonBytes = await file.slice(20, 20 + jsonLength).arrayBuffer()
  try {
    const json = JSON.parse(new TextDecoder().decode(jsonBytes).replace(/\0+$/g, '').trim()) as Record<
      string,
      unknown
    >
    return JSON.stringify(summarizeGltfJson(json, { ...glbChecks, jsonChunkBytes: jsonLength }), null, 2)
  } catch (error) {
    return JSON.stringify(
      {
        ...glbChecks,
        jsonChunkBytes: jsonLength,
        valid: false,
        reason: error instanceof Error ? `JSON 块无法解析：${error.message}` : 'JSON 块无法解析',
      },
      null,
      2,
    )
  }
}

function summarizeGltfJson(
  json: Record<string, unknown>,
  base: Record<string, unknown>,
): Record<string, unknown> {
  const count = (key: string) => (Array.isArray(json[key]) ? (json[key] as unknown[]).length : 0)
  const names = (key: string) =>
    Array.isArray(json[key])
      ? (json[key] as Array<{ name?: unknown }>)
          .map((item) => (typeof item?.name === 'string' ? item.name : ''))
          .filter(Boolean)
          .slice(0, 20)
      : []
  const asset = json.asset !== null && typeof json.asset === 'object' ? json.asset : undefined
  return {
    ...base,
    jsonTruncated: false,
    asset,
    counts: {
      scenes: count('scenes'),
      nodes: count('nodes'),
      meshes: count('meshes'),
      materials: count('materials'),
      textures: count('textures'),
      images: count('images'),
      animations: count('animations'),
      skins: count('skins'),
      cameras: count('cameras'),
    },
    sceneNames: names('scenes'),
    meshNames: names('meshes'),
    extensionsUsed: Array.isArray(json.extensionsUsed) ? json.extensionsUsed.slice(0, 50) : [],
  }
}

async function normalizeImage(
  file: File,
  mimeType: string,
): Promise<{ blob: Blob; dataUrl: string; mimeType: string; name: string }> {
  const original = await readAsDataUrl(file)
  const originalWithMime = dataUrlWithMime(original, mimeType)
  if (originalWithMime.length <= PAGE_AGENT_ATTACHMENT_LIMITS.imageDataUrlChars) {
    return { blob: file, dataUrl: originalWithMime, mimeType, name: file.name }
  }
  try {
    const source = await loadImage(originalWithMime)
    const scale = Math.min(1, SCREENSHOT_MAX_EDGE / Math.max(source.naturalWidth, source.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(source.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(source.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器无法创建图片画布')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.82, 0.72, 0.6]) {
      const blob = await canvasBlob(canvas, 'image/jpeg', quality)
      const dataUrl = await readAsDataUrl(blob)
      if (dataUrl.length > PAGE_AGENT_ATTACHMENT_LIMITS.imageDataUrlChars) continue
      const baseName = file.name.replace(/\.[^.]+$/, '')
      return {
        blob,
        dataUrl,
        mimeType: 'image/jpeg',
        name: `${baseName || 'image'}.jpg`,
      }
    }
  } catch (error) {
    throw new PageAgentAttachmentError('image-too-large', '图片过大且无法压缩到可发送大小', { cause: error })
  }
  throw new PageAgentAttachmentError('image-too-large', '图片压缩后仍超过可发送大小')
}

/** 在用户主动点击后申请一次屏幕/窗口/标签页选择，并只保留一帧截图。 */
export async function capturePageScreenshot(): Promise<File> {
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
    throw new PageAgentAttachmentError('screenshot-unavailable', '当前页面不支持截图')
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    const code = name === 'NotAllowedError' ? 'screenshot-denied' : 'screenshot-unavailable'
    throw new PageAgentAttachmentError(code, '无法获取屏幕画面', {
      cause: error,
    })
  }
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  const loaded = new Promise<void>((resolve, reject) => {
    video.addEventListener('loadedmetadata', () => resolve(), { once: true })
    video.addEventListener('error', () => reject(new Error('屏幕画面无法解码')), { once: true })
  })
  video.srcObject = stream
  try {
    await loaded
    await video.play()
    await nextPaint()
    if (video.videoWidth === 0 || video.videoHeight === 0) throw new Error('屏幕画面尺寸为空')
    const scale = Math.min(1, SCREENSHOT_MAX_EDGE / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器无法创建截图画布')
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await canvasBlob(canvas, 'image/jpeg', 0.88)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    return new File([blob], `screenshot-${stamp}.jpg`, { type: 'image/jpeg' })
  } catch (error) {
    if (error instanceof PageAgentAttachmentError) throw error
    throw new PageAgentAttachmentError('screenshot-failed', '截图失败', {
      cause: error,
    })
  } finally {
    video.pause()
    video.srcObject = null
    for (const track of stream.getTracks()) track.stop()
  }
}

/** 剪贴板与拖放都通过同一套提取逻辑去重，避免 files 与 items 重复添加同一文件。 */
export function filesFromTransfer(data: Pick<DataTransfer, 'files' | 'items'> | null | undefined): File[] {
  if (!data) return []
  const direct = Array.from(data.files ?? [])
  if (direct.length > 0) return direct
  const files: File[] = []
  const seen = new Set<File>()
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file || seen.has(file)) continue
    seen.add(file)
    files.push(file)
  }
  return files
}

/** 上传非图片文件到平台文件服务；返回的 ID 与 URL 会进入模型可见的文件引用。 */
export async function uploadPageAgentAttachment(
  file: File,
  options: {
    apiBase?: string
    headers?: Record<string, string>
    signal?: AbortSignal
    fetchImpl?: typeof fetch
  },
): Promise<{ fileId: string; url: string }> {
  const base = String(options.apiBase ?? '').replace(/\/+$/, '')
  const form = new FormData()
  form.append('file', file, file.name)
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(`${base}/infra/file/upload-with-id`, {
    method: 'POST',
    headers: options.headers ?? {},
    body: form,
    credentials: 'same-origin',
    ...(options.signal ? { signal: options.signal } : {}),
  })
  const text = await response.text().catch(() => '')
  let payload: unknown
  try {
    payload = text ? JSON.parse(text) : undefined
  } catch {
    payload = undefined
  }
  if (!response.ok) {
    const message = payloadMessage(payload) || text.slice(0, 300) || `HTTP ${response.status}`
    throw new PageAgentAttachmentError('upload-failed', message)
  }
  const data = unwrapEnvelope(payload)
  const fileId = data?.id ?? data?.fileId
  const id = typeof fileId === 'number' || typeof fileId === 'string' ? String(fileId) : ''
  if (!id) throw new PageAgentAttachmentError('upload-failed', '文件上传结果缺少 ID')
  const url =
    typeof data?.url === 'string' && data.url !== ''
      ? data.url
      : `/infra/file/content/${encodeURIComponent(id)}`
  return { fileId: id, url }
}

function unwrapEnvelope(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (record.data !== undefined && record.data !== null) {
    if (typeof record.data === 'object') return record.data as Record<string, unknown>
  }
  return record
}

function payloadMessage(value: unknown): string {
  if (value === null || typeof value !== 'object') return ''
  const record = value as Record<string, unknown>
  for (const key of ['msg', 'message']) {
    if (typeof record[key] === 'string' && record[key] !== '') return record[key]
  }
  return ''
}

function dataUrlWithMime(dataUrl: string, mimeType: string): string {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new PageAgentAttachmentError('read-failed', '图片数据无效')
  return `data:${mimeType};base64,${dataUrl.slice(comma + 1)}`
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('文件读取失败'))
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.readAsDataURL(file)
  })
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onerror = () => reject(new Error('图片无法解码'))
    image.onload = () => resolve(image)
    image.src = source
  })
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('浏览器无法压缩画面'))
      },
      type,
      quality,
    )
  })
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(fallback)
      resolve()
    }
    // 共享整屏时浏览器可能退到后台，rAF 会被暂停；定时器兜底避免截图 Promise 永久挂起。
    const fallback = setTimeout(finish, 100)
    if (typeof requestAnimationFrame === 'function')
      requestAnimationFrame(() => requestAnimationFrame(finish))
  })
}
