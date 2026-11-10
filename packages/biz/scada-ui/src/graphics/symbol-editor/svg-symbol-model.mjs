// SVG 图元的草稿模型：把「AI 画的标准 SVG」变成项目图元 content。
// 与模板 / HTML 模式并列，共用同一份部件协议；解析与取色在 canvas-kernel 的
// template/svg-symbol.mjs，这里只做「编辑器状态 ↔ 资产 content」。
import { svgSymbolParts, SVG_SYMBOL_PROMPT } from '../../../../../common/canvas-kernel/src/template/svg-symbol.mjs'

export { SVG_SYMBOL_PROMPT }

/** 按当前源码与尺寸预览一次；解析错误原样抛出，编辑器显示行列与改法。 */
export function svgPreview(source, width = 128, height = 128) {
  return svgSymbolParts(source, { width, height })
}

/**
 * 源码 + 尺寸 → 项目图元 content。
 * parts 是落库后的绘制数据，svg.source 只保留原始代码，方便下次打开继续改。
 */
export function symbolContentFromSvg(input) {
  const source = String(input?.source ?? '').trim()
  if (!source) throw new Error('SVG 内容为空：把 AI 生成的 <svg> 代码粘贴进来')
  const width = input?.width ?? 128
  const height = input?.height ?? 128
  const { parts } = svgSymbolParts(source, { width, height })
  return {
    category: input?.category,
    width,
    height,
    parts,
    ports: input?.ports ?? [],
    signals: input?.signals ?? [],
    svg: { source }
  }
}

/** 从已保存 content 还原编辑器状态；非 SVG 图元返回空源码，不伪造。 */
export function svgStateFromContent(content) {
  const source = content?.svg?.source
  return { source: typeof source === 'string' ? source : '' }
}
