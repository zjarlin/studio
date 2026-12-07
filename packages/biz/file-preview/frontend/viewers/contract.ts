/**
 * 渲染器契约。
 *
 * 与旧插件 `aio-plugin-preview/frontend/src/registry.js` **同一条约定**：
 * `render(container, file, helpers)`，返回可选的清理函数。差别只有一处：这里换成
 * Vue 侧的普通对象契约（`container` 是 `HTMLElement`），旧插件也是 DOM API，
 * 所以移植时渲染逻辑基本可以逐行搬。
 *
 * ## 为什么渲染器不写成 Vue 组件
 *
 * 十几种格式（PDF 分页 canvas、three.js 场景、DWG 的 SVG 平移缩放）都有各自的
 * DOM 生命周期与「渲染完成回调」。包成 Vue 组件会让每个查看器都要处理
 * `onMounted` + `watch` + `onUnmounted`，而它们的实际形态是「拿到字节就画一次」。
 * 用 DOM 渲染器 + 一层薄 Vue 壳（`ViewerStage.vue`）更贴合，也让十几种格式不必
 * 各写一遍组件样板。
 */

/** 交给渲染器的文件。`bytes` 一定是拷贝过的 `Uint8Array`（不持有原 File 的引用）。 */
export interface ViewerFile {
  readonly name: string
  readonly mime: string
  /** 小写、不含点；由 `extensionOf` 给出。 */
  readonly extension: string
  readonly bytes: Uint8Array
}

/** 渲染器可用的宿主能力。全部是函数，因为渲染器可能只用到一部分。 */
export interface ViewerHelpers {
  /** 一份新的 object URL（渲染器自己负责 revoke，或由 `release` 统一回收）。 */
  objectUrl(): string
  revoke(url: string): void
  /** 一行「解析信息」（实体数、页数、工作表名…），不是错误。 */
  report(message: string): void
  /** 致命错误：`ViewerStage` 会把它画成错误态并保留下载入口。 */
  fail(message: string): void
  /** 把用户编辑后的内容另存为新文件（Markdown 编辑、CSV 编辑）。 */
  exportFile(name: string, data: string | Uint8Array, mime: string): void
}

/** 清理函数；同步或异步都接受。 */
export type ViewerDispose = (() => void | Promise<void>) | undefined

export type Viewer = (
  container: HTMLElement,
  file: ViewerFile,
  helpers: ViewerHelpers,
) => Promise<ViewerDispose> | ViewerDispose

/** 取小写扩展名（与后端 `detect.ts` 同一个判据，前端只在渲染器选择时用）。 */
export function extensionOf(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? ''
  const index = base.lastIndexOf('.')
  if (index <= 0 || index === base.length - 1) return ''
  return base.slice(index + 1).toLowerCase()
}

/** 人类可读的字节数。 */
export function formatBytes(value: number): string {
  if (!Number.isFinite(value)) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

/**
 * 字节 → Blob。
 *
 * 为什么要这个函数而不是就地 `new Blob([bytes], …)`：TS 6 起 `Uint8Array` 的
 * 类型参数是 `ArrayBufferLike`，而 `BlobPart` 只接受 `ArrayBuffer` 视图；
 * 直接传会报「`SharedArrayBuffer` 不可赋给 `ArrayBuffer`」，而这批字节**一定**
 * 来自 `File.arrayBuffer()` 或 base64 解码，不可能是共享内存。断言集中在这里
 * 一处，调用点读起来仍然是一句 `blobOf(bytes, mime)`。
 */
export function blobOf(bytes: Uint8Array, mime?: string): Blob {
  return new Blob([bytes as unknown as BlobPart], mime === undefined || mime === '' ? {} : { type: mime })
}
