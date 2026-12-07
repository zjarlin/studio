/**
 * 「文件名 → 渲染器」的唯一判据（旧插件 `formats.rs::detect` 的 TS 版）。
 *
 * 为什么单独一个纯函数文件：后端 `/detect` 与前端注册表必须给出**同一个**答案，
 * 否则「后端说这是 PDF、前端按图片渲染」这类分歧要等用户打开才暴露。两端都 import
 * 这里，不做第二份实现。
 */
import { PREVIEW_FORMATS, type Renderer } from './models.ts'

/**
 * 取小写扩展名；无扩展名或点号结尾时返回空串。
 *
 * 与旧插件逐条对齐的三处边界：
 * - `a/b/c/robot.STL` → `stl`（只看最后一段，路径分隔符 `/` 与 `\` 都算）；
 * - `trailing.` → `''`（点号结尾不算扩展名）；
 * - `.env` → `''`（`index <= 0`，隐藏文件名不是扩展名）。旧插件对 `.env` 的结论也是
 *   `download` —— 尽管它的文本渲染器列表里写着 `env`。
 */
export function extensionOf(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? ''
  const index = base.lastIndexOf('.')
  if (index <= 0 || index === base.length - 1) return ''
  return base.slice(index + 1).toLowerCase()
}

/** 按扩展名给渲染器；未知或缺失回退 `download`。 */
export function detectRenderer(name: string): Renderer {
  const extension = extensionOf(name)
  if (extension === '') return 'download'
  for (const format of PREVIEW_FORMATS) {
    if (format.extensions.includes(extension)) return format.renderer
  }
  return 'download'
}

/** 扩展名 → 渲染器 的查表（前端按扩展名 O(1) 查询用）。 */
export function formatTable(
  formats: readonly { renderer: Renderer; extensions: readonly string[] }[] = PREVIEW_FORMATS,
): Map<string, Renderer> {
  const table = new Map<string, Renderer>()
  for (const format of formats) {
    for (const extension of format.extensions) table.set(extension, format.renderer)
  }
  return table
}
