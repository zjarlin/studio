import type { Renderer } from '@zjarlin/file-preview-ui/shared'

/** 当前打开的一个文件：字节留在内存，历史只存可重开的引用。 */
export interface OpenedFile {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly bytes: Uint8Array
  readonly renderer: Renderer
  /** 打开时保存到历史的 id（超限 / 失败时为 `null`）。 */
  readonly historyId: string | null
}
