// 页面组合的度量与判据内核。`metrics.mjs`（打印）与 `tests/`（夹具）共用这一份。
//
// 三件事在这里必须做对，否则 README 里的数字只是「grep 的感觉」：
//   A. 页面范围：`frontend/views/**` 只是路由壳的落点。真正的页面正文常住在 views 之外，
//      由一行 `<X v-meta=… />` 挂载（`ProjectWorkspace` 459 行、`PluginMarketPanel` 323 行）。
//   B. 样式体积：`<style src>` 的两种写法都要跟随（自闭合与成对），否则 `rule-form.css`
//      这种被 5 个页面共用的皮肤会被记成 0。
//   C. 死分支：`variant` 的字面量联合要按「调用点可达性」求不动点，才能抓到
//      「A 的死分支里调用了 B，于是 B 也只剩死分支」这种传导。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const SKIP = new Set(['node_modules', 'dist', '.git', 'artifacts', 'public', 'coverage', '.turbo'])
const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'source', 'area', 'col', 'embed', 'track', 'wbr'])
const TEMPLATE_RE = /<template>([\s\S]*)<\/template>/
const TYPE_RE = /variant\?\s*:\s*((?:'[^']+'\s*\|\s*)*'[^']+')/
const DEFAULT_RE = /variant\s*:\s*'([^']+)'/

const count = (text, re) => [...text.matchAll(re)].length
const toPosix = (p) => p.split('\\').join('/')
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const nonBlank = (css) => stripCssComments(css).split('\n').filter((l) => l.trim()).length
export const templateOf = (text) => TEMPLATE_RE.exec(text)?.[1] ?? ''
/** 注释替换为等长空白：保留字符偏移，避免把注释里写的标签当真实标签。 */
export const blankComments = (tpl) => tpl.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length))

/**
 * 把一份 `<style>` 按「最内层选择器」拆块并分类，回答「有多少行是原子类能表达的」。
 *
 * 口径是**声明条数**，不是物理行数：`transition:\n  border-color 160ms,\n  box-shadow 160ms;`
 * 是一条声明（一个 `transition-[…]` 类就能表达），按行数会把它虚报成三条。
 *
 * 解析要点：`@media` / `@supports` / `@layer` / `@container` / `@scope` 只是包装层，不计分，
 * 要把它们的正文当普通规则继续拆；否则整个 media 块会被当成一条规则，里面的 20 条布局
 * 要么全算「其他」、要么全算「布局」。`@keyframes` 反过来——它整棵子树的声明都算动画。
 */
const LAYOUT_PROP = /^\s*(display|flex|flex-(direction|wrap|grow|shrink|basis)|align-|justify-|gap|row-gap|column-gap|margin|padding|width|height|min-width|max-width|min-height|max-height|inset|top|right|bottom|left|position|overflow|aspect-ratio|order|grid|column|row)\b/
const STYLE_WRAPPER = /^@(media|supports|layer|container|scope|document|starting-style)\b/
const STYLE_KEYFRAMES = /^@(-[a-z]+-)?keyframes\b/
const STYLE_PSEUDO = /::?(before|after|marker|-webkit-|placeholder|selection|backdrop)/

/** `{ 'display: flex', 'gap: 8px' }` → 每组一个字符串，括号与引号里的 `;` 不切。 */
function splitDeclarations(body) {
  const out = []
  let buf = ''
  let depth = 0
  let quote = null
  for (const ch of body) {
    if (quote) {
      buf += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue }
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ';' && depth === 0) {
      if (buf.trim()) out.push(buf.trim())
      buf = ''
      continue
    }
    buf += ch
  }
  if (buf.trim()) out.push(buf.trim())
  return out
}

/**
 * 极简 CSS 树：只在「选择器 / 声明 / 花括号」三件事上正确，够用即可。
 * 不用正则吞 `.a{…}`，是因为嵌套（`@media`、`&::before`、`@keyframes`）正是要拆开的地方。
 */
function parseCssTree(css) {
  const root = { head: null, decls: [], children: [] }
  const stack = [root]
  let buf = ''
  const flushDecls = (frame) => {
    if (buf.trim()) frame.decls.push(...splitDeclarations(buf))
    buf = ''
  }
  for (const ch of css) {
    const frame = stack[stack.length - 1]
    if (ch === '{') {
      const node = { head: buf.trim(), decls: [], children: [] }
      buf = ''
      frame.children.push(node)
      stack.push(node)
    } else if (ch === ';') {
      // 声明在 `;` 处结算。少了这一步，`.a{display:flex;&::before{…}}` 会把
      // `display:flex;&::before` 当成子规则的选择器，父规则的声明整条丢失。
      flushDecls(frame)
    } else if (ch === '}') {
      flushDecls(frame)
      if (stack.length > 1) stack.pop()
    } else {
      buf += ch
    }
  }
  flushDecls(stack[stack.length - 1])
  return root
}

/** 皮肤类声明：有等价原子类（`border-line` / `text-body` / `shadow-light` / `cursor-pointer`…）。 */
const SKIN_PROP = /^\s*(border(-(top|right|bottom|left|radius|color|style|width))?|background(-(color|repeat|attachment))?|color|font(-(size|weight|style|family|variant))?|line-height|letter-spacing|text-(align|transform|decoration|overflow)|white-space|vertical-align|box-shadow|border-radius|opacity|z-index|cursor|pointer-events|user-select|object-fit|object-position|list-style(-type)?|outline(-(color|style|width|offset))?|transform|transition(-(property|duration|timing-function|delay))?|visibility|box-sizing|fill|stroke|filter|backdrop-filter|resize|appearance)\b/

/** 无论如何都表达不了的声明：渐变、SCSS 插值、字体平滑、content 字面量。 */
const UNAMIGRATABLE = /(linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient|\$[a-z]|-webkit-font-smoothing|-moz-osx-font-smoothing|^\s*content\s*:|@apply|var\(--[a-z-]*-stop)/

/** SCSS/Less 的 `//` 行注释：不在引号与括号里时截断到行尾。`url(https://…)` 不会被吃掉。 */
function stripLineComments(css) {
  let out = ''
  let quote = null
  let depth = 0
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i]
    if (quote) {
      out += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; out += ch; continue }
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === '/' && css[i + 1] === '/' && depth === 0) {
      while (i < css.length && css[i] !== '\n') i += 1
      out += '\n'
      continue
    }
    out += ch
  }
  return out
}

export function classifyCssBlock(css) {
  // 四个桶的语义必须一眼分清，否则「布局占多少」这种结论会算错：
  //   layout  可原子化的布局声明（display/flex/grid/gap/margin/padding/尺寸/定位/溢出）
  //   skin    可原子化的皮肤声明（border/color/background/font/shadow/cursor/transition…）
  //   permitted 三类许可（@keyframes / :deep(.el-*) / 伪元素装饰）—— 允许留在 <style>
  //   other   其余（渐变、SCSS 插值、字体平滑…）—— 也是允许留在 <style> 的，但原因不同
  const out = { layout: 0, skin: 0, keyframes: 0, deep: 0, pseudo: 0, other: 0, total: 0 }
  const addKeyframes = (node) => {
    out.keyframes += node.decls.length
    for (const child of node.children) addKeyframes(child)
  }
  const bucket = (decls) => {
    let layout = 0
    let skin = 0
    for (const d of decls) {
      if (UNAMIGRATABLE.test(d)) continue
      if (LAYOUT_PROP.test(d)) layout += 1
      else if (SKIN_PROP.test(d)) skin += 1
    }
    out.layout += layout
    out.skin += skin
    out.other += decls.length - layout - skin
  }
  // `lang="scss"` 允许 `.a { display: flex; @media (…) { padding: 4px } }`：
  // 包装层自己的声明虽然写在 @media 的括号里，语义上仍属于最近的选择器。
  const walk = (node, owner = null, inDeep = false) => {
    for (const child of node.children) {
      const head = child.head || ''
      if (STYLE_KEYFRAMES.test(head)) { addKeyframes(child); continue }
      // `:deep(.el-upload){ .el-upload-dragger{…} }`：`lang="scss"` 的嵌套子规则
      // 不会重复写 `:deep(`，但语义上仍是 Element Plus 内部结构，必须整棵子树都算许可。
      const deepHere = inDeep || head.includes(':deep(')
      if (STYLE_WRAPPER.test(head)) {
        if (owner) {
          if (deepHere) out.deep += child.decls.length
          else bucket(child.decls)
        }
        walk(child, owner, deepHere)
        continue
      }
      const decls = child.decls
      if (deepHere) out.deep += decls.length
      else if (STYLE_PSEUDO.test(head)) out.pseudo += decls.length
      else bucket(decls)
      // `&::before` 这类嵌套规则（`<style lang="scss">`）要单独归类，不能并进父规则的声明。
      if (child.children.length) walk(child, head, deepHere)
    }
  }
  walk(parseCssTree(stripLineComments(css.replace(/\/\*[\s\S]*?\*\//g, ''))))
  out.total = out.layout + out.skin + out.keyframes + out.deep + out.pseudo + out.other
  return out
}

export function classifyStyle(text) {
  const out = { layout: 0, skin: 0, keyframes: 0, deep: 0, pseudo: 0, other: 0, total: 0 }
  for (const block of styleBlocksOf(text)) {
    for (const key of Object.keys(out)) out[key] += block.counts[key]
  }
  return out
}

/**
 * 把一份 SFC 的每个内联 `<style>` 块分开返回。C1b 要回答的是「这个块为什么还留着
 * layout/skin 声明」，按文件聚合会把「一块有注释、一块没有」混成同一个结论。
 */
export function styleBlocksOf(text) {
  const blocks = []
  for (const m of text.matchAll(/<style([^>]*?)>([\s\S]*?)<\/style>/g)) {
    if (/\bsrc\s*=/.test(m[1])) continue
    if (!m[2].trim()) continue
    const start = text.slice(0, m.index).split('\n').length
    blocks.push({
      index: m.index,
      line: start,
      header: m[1],
      css: m[2],
      counts: classifyCssBlock(m[2])
    })
  }
  return blocks
}

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, filter, out)
    else if (filter(full)) out.push(full)
  }
  return out
}

/**
 * 模板里的「variant 条件区域」。`<x v-if="variant === 'page'">` 覆盖 [start, end)；
 * `v-else` 覆盖兄弟链之外的所有取值。调用点按位置归到最内层区域。
 */
export function variantRegions(tpl) {
  const src = blankComments(tpl)
  const events = []
  for (const m of src.matchAll(/<([A-Za-z][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    events.push({ kind: m[3] ? 'self' : 'open', index: m.index, end: m.index + m[0].length, name: m[1], attrs: m[2] })
  }
  for (const m of src.matchAll(/<\/([A-Za-z][\w.:-]*)\s*>/g)) {
    events.push({ kind: 'close', index: m.index, name: m[1] })
  }
  events.sort((a, b) => a.index - b.index || (a.kind === 'close' ? 1 : -1))

  const regions = []
  const stack = []
  const chains = new Map() // depth → 当前兄弟链上出现过的 variant 取值
  for (const ev of events) {
    const depth = stack.length
    if (ev.kind === 'open' || ev.kind === 'self') {
      const attrs = ev.attrs ?? ''
      const conds = [...attrs.matchAll(/v-(else-if|if)="([^"]*)"/g)]
      const found = conds.map((c) => /variant\s*===\s*'([^']+)'/.exec(c[2])).find(Boolean)
      const isElse = /(^|\s)v-else(\s|$)/.test(attrs)
      let cond = null
      if (found) {
        cond = { value: found[1], chain: [found[1]] }
        chains.set(depth, [found[1]])
      } else if (isElse && chains.has(depth)) {
        cond = { value: null, chain: [...chains.get(depth)] }
        chains.set(depth, [...chains.get(depth), null])
      } else if (ev.kind === 'open') {
        chains.delete(depth + 1)
      }
      const selfClosed = ev.kind === 'self' || VOID.has(ev.name.toLowerCase())
      if (selfClosed) {
        if (cond) regions.push({ start: ev.index, end: ev.end, value: cond.value, chain: cond.chain, depth })
        continue
      }
      stack.push({ name: ev.name, start: ev.end, cond, depth })
      continue
    }
    let at = -1
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].name === ev.name) {
        at = i
        break
      }
    }
    if (at < 0) continue
    while (stack.length > at) {
      const frame = stack.pop()
      if (frame.cond) {
        regions.push({ start: frame.start, end: ev.index, value: frame.cond.value, chain: frame.cond.chain, depth: frame.depth })
      }
      chains.delete(frame.depth + 1)
    }
  }
  for (const frame of stack) {
    if (frame.cond) {
      regions.push({ start: frame.start, end: src.length, value: frame.cond.value, chain: frame.cond.chain, depth: frame.depth })
    }
  }
  return regions
}

/** 把一个包根下的全部 `.vue` 读成 `{ file, text }`，供 `analyze()` 使用。 */
export function walkSources(dir) {
  return walk(dir, (f) => f.endsWith('.vue')).map((file) => ({ file, text: readFileSync(file, 'utf8') }))
}

/**
 * 对一组 `{file, text}` 求全部指标。`root` 只用于打印相对路径。
 *
 * 只接受源文件列表、不接受目录，是为了让夹具能构造任意形状而不用落地成真仓库；
 * 真实调用由 `metrics.mjs` 用 `walkSources()` 拼出参数。
 *
 * @param {{ root: string, sources: Array<{file: string, text: string}>, extraDirs?: string[] }} options
 *   `sources` 里每个 `file` 是绝对路径；`extraDirs` 里的 `.vue` 也计入「全仓对照」与使用面
 *   （宿主 `ui/src`），但不参与页面范围判定。
 */
export function analyze({ root, sources, extraDirs = [] }) {
  const rel = (p) => toPosix(relative(root, p))
  const texts = new Map(sources.map((s) => [resolve(s.file), s.text]))
  const VUE = [...texts.keys()]
  const extras = extraDirs.flatMap((dir) => walk(dir, (f) => f.endsWith('.vue')))
  for (const file of extras) {
    if (!texts.has(resolve(file))) texts.set(resolve(file), readFileSync(file, 'utf8'))
  }

  const isView = (f) => /\/frontend\/views\/.+\.vue$/.test(toPosix(f))
  const VIEWS = VUE.filter(isView)
  const VIEW_SET = new Set(VIEWS.map((f) => resolve(f)))

  // ── 样式清点：内联 + 跟随 <style src> ──
  function styleProfile(file) {
    const text = texts.get(file) ?? readFileSync(file, 'utf8')
    const inline = []
    const links = []
    for (const m of text.matchAll(/<style([^>]*?)>([\s\S]*?)<\/style>/g)) {
      const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(m[1])
      if (src) links.push({ from: src[1], body: m[2].trim() ? m[2] : null })
      else if (m[2].trim()) inline.push(m[2])
    }
    for (const m of text.matchAll(/<style([^>]*?)\/>/g)) {
      const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(m[1])
      if (src) links.push({ from: src[1], body: null })
    }
    const external = links.map(({ from, body }) => {
      let content = body
      let target = null
      if (!content) {
        const candidate = resolve(dirname(file), from)
        if (existsSync(candidate)) {
          target = candidate
          content = readFileSync(candidate, 'utf8')
        }
      }
      return { from, file: target ? rel(target) : null, lines: content ? nonBlank(content) : 0 }
    })
    return {
      text,
      inline_lines: inline.reduce((n, css) => n + nonBlank(css), 0),
      external,
      external_lines: external.reduce((n, e) => n + e.lines, 0),
      style_tags: count(text, /<style[\s>/]/g)
    }
  }

  // ── 页面范围：views ∪ 被 views 直接挂载的页面体 ──
  function mountedChildren(file) {
    const map = new Map()
    for (const m of (texts.get(file) ?? '').matchAll(/import\s+(\w+)\s+from\s+['"](\.[^'"]+\.vue)['"]/g)) {
      map.set(m[1], resolve(dirname(file), m[2]))
    }
    const body = blankComments(templateOf(texts.get(file) ?? ''))
    return [...map.entries()].filter(([alias]) => new RegExp(`<${alias}[\\s/>]`).test(body)).map(([, t]) => t)
  }
  const mountSites = new Map()
  for (const file of VUE) {
    for (const child of mountedChildren(file)) {
      if (!mountSites.has(child)) mountSites.set(child, [])
      mountSites.get(child).push(file)
    }
  }
  const pageBodies = []
  for (const view of VIEWS) {
    for (const child of mountedChildren(view)) {
      if (VIEW_SET.has(child) || pageBodies.some((b) => b.file === child)) continue
      pageBodies.push({ file: child, via: rel(view), mounts: mountSites.get(child).length })
    }
  }

  // ── 计数 ──
  const totals = {
    views_with_style_tag: 0, views_inline: 0, views_external: 0, views_with_declarations: 0,
    bodies_inline: 0, bodies_external: 0,
    deep_el: 0, deep_el_files: 0, static_style: 0, static_style_files: 0,
    grid: 0, grid_files: 0, form_items: 0, form_items_ge6: 0, details: 0,
    scope_deep_el: 0, scope_static_style: 0, scope_grid: 0, scope_form_items: 0
  }
  const sharedSkins = new Map()
  for (const entry of [...VIEWS.map((f) => ({ file: resolve(f), via: null })), ...pageBodies]) {
    const p = styleProfile(entry.file)
    for (const e of p.external) if (e.file && e.lines) sharedSkins.set(e.file, e.lines)
    if (entry.via) {
      totals.bodies_inline += p.inline_lines
      totals.bodies_external += p.external_lines
    } else {
      const fields = count(p.text, /<el-form-item|<ElFormItem/g)
      const deepEl = count(p.text, /:deep\(\.el-/g)
      const staticStyle = count(p.text, / style="/g)
      const grid = count(p.text, /grid-template-columns/g)
      totals.views_with_style_tag += p.style_tags > 0 ? 1 : 0
      totals.views_inline += p.inline_lines
      totals.views_external += p.external_lines
      totals.views_with_declarations += p.inline_lines + p.external_lines > 0 ? 1 : 0
      totals.deep_el += deepEl
      totals.deep_el_files += deepEl ? 1 : 0
      totals.static_style += staticStyle
      totals.static_style_files += staticStyle ? 1 : 0
      totals.grid += grid
      totals.grid_files += grid ? 1 : 0
      totals.form_items += fields
      totals.form_items_ge6 += fields >= 6 ? 1 : 0
      totals.details += count(p.text, /<details/g)
    }
    totals.scope_deep_el += count(p.text, /:deep\(\.el-/g)
    totals.scope_static_style += count(p.text, / style="/g)
    totals.scope_grid += count(p.text, /grid-template-columns/g)
    totals.scope_form_items += count(p.text, /<el-form-item|<ElFormItem/g)
  }

  // ── 字面量 variant：调用点 + 分支可达性不动点 ──
  const componentNameOf = (file, text) => {
    const m = /defineOptions\(\{\s*name:\s*'([^']+)'/.exec(text)
    return m ? m[1] : toPosix(file).split('/').pop().replace(/\.[^.]+$/, '')
  }
  const declarations = []
  for (const [file, text] of texts) {
    const m = TYPE_RE.exec(text)
    if (!m) continue
    const values = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
    if (values.length < 2) continue
    declarations.push({ file, name: componentNameOf(file, text), values, default: DEFAULT_RE.exec(text)?.[1] ?? null })
  }
  const declByName = new Map(declarations.map((d) => [d.name, d]))
  const callSites = []
  for (const [file, text] of texts) {
    const tpl = templateOf(text)
    if (!tpl) continue
    const owner = componentNameOf(file, text)
    const regions = declByName.has(owner) ? variantRegions(tpl) : []
    for (const tag of blankComments(tpl).matchAll(/<([A-Za-z][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
      const decl = declByName.get(tag[1])
      if (!decl) continue
      const attrs = tag[2] ?? ''
      const site = { file: rel(file), owner, target: decl.name, values: new Set(), unknown: false, passthrough: false }
      const bound = /:variant\s*=\s*(["'])((?:(?!\1).)*)\1/.exec(attrs)
      const literal = /(^|\s)variant\s*=\s*(["'])((?:(?!\2).)*)\2/.exec(attrs)
      if (bound) {
        const expr = bound[2]
        if (expr.trim() === 'variant' && declByName.has(owner)) site.passthrough = true
        const hits = [...expr.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((v) => decl.values.includes(v))
        hits.forEach((v) => site.values.add(v))
        if (!hits.length && !site.passthrough) site.unknown = true
      } else if (literal) {
        if (decl.values.includes(literal[3])) site.values.add(literal[3])
        else site.unknown = true
      } else if (decl.default) {
        site.values.add(decl.default)
      } else {
        site.unknown = true
      }
      site.region = regions.filter((r) => tag.index >= r.start && tag.index < r.end).sort((a, b) => b.depth - a.depth)[0] ?? null
      callSites.push(site)
    }
  }

  const live = new Map(declarations.map((d) => [d.name, new Set(d.values)]))
  for (let round = 0; round < 12; round += 1) {
    const next = new Map(declarations.map((d) => [d.name, new Set()]))
    for (const site of callSites) {
      if (site.region) {
        const ownerLive = live.get(site.owner) ?? new Set()
        const alive = site.region.value !== null
          ? ownerLive.has(site.region.value)
          : [...ownerLive].some((v) => !site.region.chain.includes(v))
        if (!alive) continue
      }
      const bucket = next.get(site.target)
      if (!bucket) continue
      if (site.passthrough) {
        // 透传 `:variant="variant"`：宿主收窄到什么，下游就只能收到什么。
        // 若该调用点还落在宿主的某个 `v-if` 分支里，再与分支取值求交。
        const region = site.region
        for (const v of live.get(site.owner) ?? []) {
          if (!declByName.get(site.target).values.includes(v)) continue
          if (region && region.value !== null && region.value !== v) continue
          if (region && region.value === null && region.chain.includes(v)) continue
          bucket.add(v)
        }
      }
      for (const v of site.values) bucket.add(v)
      if (site.unknown) for (const v of declByName.get(site.target).values) bucket.add(v)
    }
    let stable = true
    for (const d of declarations) {
      const before = live.get(d.name)
      const after = next.get(d.name)
      if (before.size !== after.size || [...after].some((v) => !before.has(v))) stable = false
      live.set(d.name, after)
    }
    if (stable) break
  }

  const literalVariants = declarations.map((d) => {
    const sites = callSites.filter((s) => s.target === d.name)
    // 零调用点 = 「组件在本仓没被用到」，不是「分支写死了」：C7 只对真有调用点的组件判死。
    // 这两件事混在一起，会把「给外部消费者导出的共享件」误判成死码。
    const dead = sites.length
      ? d.values.filter((v) => !(live.get(d.name) ?? new Set()).has(v))
      : []
    return {
      file: rel(d.file),
      name: d.name,
      values: d.values,
      default: d.default,
      call_sites: sites.length,
      live_values: [...(live.get(d.name) ?? [])],
      dead_branches: dead,
      callers: callSites
        .filter((s) => s.target === d.name)
        .map((s) => `${s.file}${s.values.size ? ` variant=${[...s.values].join('|')}` : s.passthrough ? ' :variant="variant"' : ' （省略，取默认）'}${s.unknown ? '（动态）' : ''}`)
    }
  })

  const componentUsers = (name) => {
    const users = new Set()
    const hit = (text) => new RegExp(`<${name}[\\s/>]`).test(blankComments(templateOf(text)))
    for (const [file, text] of texts) if (hit(text)) users.add(rel(file))
    return users.size
  }

  // `ui-kit` 是「组件库也要用原子类」这条规则的计量对象：只看它自己的组件目录，
  // 不含 `features/`（那是宿主功能切片，不是可发布组件）。
  const componentRoots = [
    join(root, 'studio/packages/common/components/ui-icon/frontend'),
    join(root, 'studio/packages/common/components/ui-overlay/frontend'),
    join(root, 'studio/packages/common/components/ui-uploader/frontend'),
    join(root, 'studio/packages/common/components/ui-editor/frontend'),
    join(root, 'studio/packages/common/components/ui-map-picker/frontend'),
    join(root, 'studio/packages/common/components/ui-compose/frontend'),
    join(root, 'studio/packages/common/infra-ui/ui-data-view/frontend'),
    join(root, 'studio/packages/common/infra-ui/ui-form-kit/frontend'),
    join(root, 'studio/packages/common/infra-ui/navigation/frontend'),
    join(root, 'packages/common/ui-kit/frontend/components')
  ].filter((dir) => existsSync(dir))
  const componentFiles = componentRoots.flatMap((dir) => walk(dir, (f) => f.endsWith('.vue')))
  const COMPONENT_KEYS = ['layout', 'skin', 'keyframes', 'deep', 'pseudo', 'other', 'total']
  const componentStyle = {
    files: componentFiles.length,
    with_css: 0,
    physical_lines: 0,
    // 可原子化的两类（layout + skin）单独给出，是批 1 的工作量；
    // permitted（keyframes/deep/pseudo）与 other（渐变、SCSS 插值）留 `<style>` 是合规的。
    migratable: 0,
    permitted: 0,
    files_detail: []
  }
  for (const k of COMPONENT_KEYS) componentStyle[k] = 0
  for (const file of componentFiles) {
    const text = readFileSync(file, 'utf8')
    const c = classifyStyle(text)
    const physical = [...text.matchAll(/<style([^>]*?)>([\s\S]*?)<\/style>/g)]
      .filter((m) => !/\bsrc\s*=/.test(m[1]))
      .reduce((n, m) => n + nonBlank(m[2]), 0)
    if (!c.total) continue
    componentStyle.with_css += 1
    componentStyle.physical_lines += physical
    for (const k of COMPONENT_KEYS) componentStyle[k] += c[k]
    componentStyle.files_detail.push({
      file: rel(file),
      physical_lines: physical,
      migratable: c.layout + c.skin,
      permitted: c.keyframes + c.deep + c.pseudo,
      ...c
    })
  }
  componentStyle.migratable = componentStyle.layout + componentStyle.skin
  componentStyle.permitted = componentStyle.keyframes + componentStyle.deep + componentStyle.pseudo
  componentStyle.files_detail.sort((a, b) => b.migratable - a.migratable)

  const repo = {
    vue_files: texts.size,
    deep_all: [...texts.values()].reduce((n, t) => n + count(t, /:deep\(/g), 0),
    grid_template_files: [...texts.values()].filter((t) => t.includes('grid-template-columns')).length,
    two_col_minmax_files: [...texts.values()].filter((t) => /minmax\([^)]*\)\s*minmax\(0(px)?,\s*1fr\)/.test(t)).length,
    details: [...texts.values()].reduce((n, t) => n + count(t, /<details/g), 0),
    ref_props_files: [...texts.values()].filter((t) => /ref\(props\./.test(t)).length
  }

  return {
    scope: {
      views: VIEWS.length,
      page_bodies: pageBodies.length,
      page_bodies_single_mount: pageBodies.filter((b) => b.mounts === 1).length,
      page_units: VIEWS.length + pageBodies.length
    },
    css: {
      views_inline: totals.views_inline,
      views_external: totals.views_external,
      views_total: totals.views_inline + totals.views_external,
      page_bodies_inline: totals.bodies_inline,
      page_bodies_external: totals.bodies_external,
      // 按文件去重：`rule-form.css` 被 5 个页面引用，按页面累加会把同一份皮肤数 5 遍。
      // 这一列才是「仓库里真的存在多少页面 CSS」，批次收尾时用它比对。
      page_scope_distinct:
        totals.views_inline +
        totals.bodies_inline +
        [...sharedSkins.values()].reduce((n, v) => n + v, 0),
      page_scope_total: totals.views_inline + totals.views_external + totals.bodies_inline + totals.bodies_external,
      shared_external_skins: [...sharedSkins.entries()].map(([file, lines]) => ({ file, lines }))
    },
    views: {
      with_style_tag: totals.views_with_style_tag,
      with_declarations: totals.views_with_declarations,
      deep_el: totals.deep_el,
      deep_el_files: totals.deep_el_files,
      static_style: totals.static_style,
      static_style_files: totals.static_style_files,
      grid: totals.grid,
      grid_files: totals.grid_files,
      form_items: totals.form_items,
      form_items_ge6: totals.form_items_ge6,
      details: totals.details
    },
    page_scope: {
      deep_el: totals.scope_deep_el,
      static_style: totals.scope_static_style,
      grid: totals.scope_grid,
      form_items: totals.scope_form_items
    },
    repo,
    component_style: componentStyle,
    literal_variants: literalVariants,
    high_level_users: {
      ContentWrap: componentUsers('ContentWrap'),
      CardMatrix: componentUsers('CardMatrix'),
      ContentCard: componentUsers('ContentCard')
    },
    page_bodies: pageBodies.map(({ file, via, mounts }) => {
      const p = styleProfile(file)
      return { file: rel(file), via, mounts, inline_lines: p.inline_lines, external: p.external }
    })
  }
}
