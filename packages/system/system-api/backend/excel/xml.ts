/**
 * 极小 XML 解析器（只够读 SpreadsheetML）。
 *
 * ## 为什么手写而不上 `fast-xml-parser` / `xmldom`
 *
 * 本仓的约束是**不新增 npm 依赖**（两份锁文件都有并行改动未提交）。而这里要读的
 * XML 有一个极强的性质：它由 Excel / POI 生成，**没有** DTD、没有实体引用、
 * 没有 CDATA（SpreadsheetML 里字符串一律走 `t="s"` 的共享表或 `inlineStr`），
 * 也没有命名空间前缀混用（`<x:row>` 那种），全是默认命名空间下的扁平元素。
 *
 * 于是需要的能力收成四件事：切标签、认自闭合、认属性、按名字找子元素。
 * 一个通用解析器会引入 `<!DOCTYPE>` 外部实体（XXE）这类**必须防**的面 —— 手写
 * 反而更安全：这里把任何 `<!` 开头的声明当注释丢弃，不解析实体。
 *
 * ## 文本要按**原样**保留
 *
 * `<t>` 里可能有前导/尾随空格（`xml:space="preserve"`），也可能有 `&amp;` 这类
 * 五个预定义实体与 `&#10;` 数字实体。这两点都要还原，否则「用户在 Excel 里输入
 * `a & b`」导出再导入会变成 `a &amp; b`。
 */

/** 一个 XML 元素。`text` 是**直接**文本（不含子元素的文本，已解码实体）。 */
export interface XmlElement {
  readonly name: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly XmlElement[]
  readonly text: string
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/** 解码五个预定义实体与十进制/十六进制数字实体。 */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) {
    return text
  }
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[body] ?? whole
  })
}

/** 编码文本节点（写侧用）。 */
export function encodeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** 编码属性值（写侧用）。 */
export function encodeXmlAttribute(text: string): string {
  return encodeXmlText(text).replace(/"/g, '&quot;')
}

/**
 * 把 XML 文本解析成一棵树。
 *
 * 返回**根元素的子元素列表**（SpreadsheetML 的根是 `<worksheet>` / `<workbook>`，
 * 调用方自己按名字挑）。忽略：XML 声明、注释、处理指令。
 */
export function parseXml(source: string): readonly XmlElement[] {
  const roots: XmlElement[] = []
  const stack: { name: string; attributes: Record<string, string>; children: XmlElement[]; text: string }[] = []
  let cursor = 0

  const pushText = (text: string): void => {
    if (text.length === 0) {
      return
    }
    const top = stack[stack.length - 1]
    if (top === undefined) {
      return
    }
    top.text += decodeEntities(text)
  }

  while (cursor < source.length) {
    const open = source.indexOf('<', cursor)
    if (open < 0) {
      pushText(source.slice(cursor))
      break
    }
    if (open > cursor) {
      pushText(source.slice(cursor, open))
    }
    if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4)
      cursor = end < 0 ? source.length : end + 3
      continue
    }
    if (source.startsWith('<![CDATA[', open)) {
      const end = source.indexOf(']]>', open + 9)
      const body = source.slice(open + 9, end < 0 ? source.length : end)
      // CDATA 的内容**不**做实体解码，原样塞进文本。
      const top = stack[stack.length - 1]
      if (top !== undefined) {
        top.text += body
      }
      cursor = end < 0 ? source.length : end + 3
      continue
    }
    if (source.startsWith('<?', open) || source.startsWith('<!', open)) {
      const end = source.indexOf('>', open)
      cursor = end < 0 ? source.length : end + 1
      continue
    }
    const close = findTagEnd(source, open + 1)
    if (close < 0) {
      break
    }
    const raw = source.slice(open + 1, close)
    cursor = close + 1
    if (raw.startsWith('/')) {
      const element = stack.pop()
      if (element === undefined) {
        continue
      }
      emit({ name: element.name, attributes: element.attributes, children: element.children, text: element.text })
      continue
    }
    const selfClosing = raw.endsWith('/')
    const body = selfClosing ? raw.slice(0, -1) : raw
    const space = body.search(/[\s]/)
    const name = (space < 0 ? body : body.slice(0, space)).trim()
    const attributes = space < 0 ? {} : parseAttributes(body.slice(space))
    if (selfClosing) {
      emit({ name, attributes, children: [], text: '' })
      continue
    }
    stack.push({ name, attributes, children: [], text: '' })
  }

  function emit(element: XmlElement): void {
    const parent = stack[stack.length - 1]
    if (parent === undefined) {
      roots.push(element)
      return
    }
    parent.children.push(element)
  }

  return roots
}

/** `>` 的下标；跳过引号里的 `>`。 */
function findTagEnd(source: string, from: number): number {
  let quote: string | null = null
  for (let index = from; index < source.length; index += 1) {
    const character = source[index]
    if (quote !== null) {
      if (character === quote) {
        quote = null
      }
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === '>') {
      return index
    }
  }
  return -1
}

/** `名="值" 名='值'` → 对象。 */
function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  const pattern = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g
  let match = pattern.exec(source)
  while (match !== null) {
    const name = match[1] ?? ''
    const value = match[3] ?? match[4] ?? ''
    attributes[name] = decodeEntities(value)
    match = pattern.exec(source)
  }
  return attributes
}

/** 按名字找**直接**子元素（只看本地名，忽略前缀）。 */
export function childOf(element: XmlElement, name: string): XmlElement | undefined {
  return element.children.find((child) => localNameOf(child.name) === name)
}

/** 按名字找全部直接子元素。 */
export function childrenOf(element: XmlElement, name: string): readonly XmlElement[] {
  return element.children.filter((child) => localNameOf(child.name) === name)
}

/** 深度优先找第一个匹配的后代（含自身）。 */
export function findDescendant(element: XmlElement, name: string): XmlElement | undefined {
  if (localNameOf(element.name) === name) {
    return element
  }
  for (const child of element.children) {
    const found = findDescendant(child, name)
    if (found !== undefined) {
      return found
    }
  }
  return undefined
}

/** 去掉 `x:` 前缀。 */
export function localNameOf(name: string): string {
  const colon = name.indexOf(':')
  return colon < 0 ? name : name.slice(colon + 1)
}
