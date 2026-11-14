import crypto from 'node:crypto'

export const isInlineImage = file => /\.(png|gif|svg)$/i.test(file)
export const adaptedResourcePath = file => isInlineImage(file) ? `__page_symbols__/resources/image-${crypto.createHash('sha256').update(file).digest('hex').slice(0, 20)}.ts` : file

// 仅接入已识别的PNG/GIF原字节，不转码、不裁剪、不把任意二进制伪装成源码。
export function inlineImageModule(file, archived, { dom, vue } = {}) {
  if (file.toLowerCase().endsWith('.svg')) { return inlineSvgModule(file, archived, { dom, vue }) }
  if (!isInlineImage(file) || archived.encoding !== 'base64') { throw new Error(`不支持内嵌资源：${file}`) }
  const bytes = Buffer.from(archived.content, 'base64')
  if (bytes.toString('base64') !== archived.content) { throw new Error(`资源base64不是规范编码：${file}`) }
  const png = file.toLowerCase().endsWith('.png')
  const valid = png ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'))
  if (!valid) { throw new Error(`资源签名与扩展名不符：${file}`) }
  const mime = png ? 'image/png' : 'image/gif'
  return { path: adaptedResourcePath(file), content: `export default ${JSON.stringify(`data:${mime};base64,${archived.content}`)};\n`, originalSha256: crypto.createHash('sha256').update(bytes).digest('hex'), changes: [{ kind: 'inline-original-image', source: file, bytes: bytes.length, mime, ...(archived.restored ? { archive: archived.archive } : {}) }], imports: [], blockers: [], icons: [] }
}

// SVG作为惰性的图片data URI使用；保留原文与中文标识，只接受已审核的静态绘图元素。
function inlineSvgModule(file, archived, { dom, vue }) {
  if (archived.encoding || !dom || !vue || /<!DOCTYPE|<!ENTITY|<\?/i.test(archived.content)) { throw new Error(`SVG来源或解析器不合法：${file}`) }
  const tree = dom.parse(archived.content)
  const allowed = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'style', 'title', 'desc'])
  const validateValue = value => {
    const clean = value.replace(/url\(\s*(?:"#[^"\\]*"|'#[^'\\]*'|#[^\s)'"\\]*)\s*\)/gi, '')
    if (/url\s*\(|@import|\\/i.test(clean)) { throw new Error(`SVG含外部资源：${file}`) }
  }
  const visit = node => {
    if (node.type === 1) {
      if (!allowed.has(node.tag.toLowerCase())) { throw new Error(`SVG含非静态元素：${node.tag}`) }
      for (const prop of node.props) {
        if (prop.type !== 6 || /^(?:on|href$|xlink:href$)/i.test(prop.name)) { throw new Error(`SVG含活动属性：${file}`) }
        validateValue(prop.value?.content ?? '')
      }
      if (node.tag === 'style') {
        const css = node.children.map(child => child.content ?? '').join('')
        const parsed = vue.compileStyle({ source: css, filename: file, id: 'svg-resource' })
        if (parsed.errors.length) { throw parsed.errors[0] }
        parsed.rawResult.root.walkDecls(declaration => validateValue(declaration.value))
        parsed.rawResult.root.walkAtRules(rule => validateValue(`@${rule.name} ${rule.params}`))
      }
    }
    if (![0, 1, 2, 3].includes(node.type)) { throw new Error(`SVG含动态表达式：${file}`) }
    for (const child of node.children ?? []) { visit(child) }
  }
  const roots = tree.children.filter(node => node.type === 1)
  if (roots.length !== 1 || roots[0].tag !== 'svg') { throw new Error(`SVG缺少唯一根：${file}`) }
  visit(tree)
  const bytes = Buffer.from(archived.content)
  const mime = 'image/svg+xml'
  return { path: adaptedResourcePath(file), content: `export default ${JSON.stringify(`data:${mime};base64,${bytes.toString('base64')}`)};\n`, originalSha256: crypto.createHash('sha256').update(bytes).digest('hex'), changes: [{ kind: 'inline-original-image', source: file, bytes: bytes.length, mime }], imports: [], blockers: [], icons: [] }
}
