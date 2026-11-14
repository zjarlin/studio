import crypto from 'node:crypto'
import path from 'node:path'

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex')

// 原稿单独归档；适配稿保留真实Sass输出，外部导入及资源引用绝不静默丢弃。
export function preprocessSourceStyles(pack, { sass, vue }) {
  const transformations = []
  const external = new Map()
  for (const file of pack.files.filter(file => file.path.endsWith('.vue'))) {
    for (const style of vue.parse(file.content, { filename: file.path }).descriptor.styles) {
      if (!style.src || !['scss', 'sass'].includes(style.lang)) { continue }
      if (!style.src.startsWith('.')) { throw new Error(`Sass外部样式必须是包内相对引用：${file.path}`) }
      const sourcePath = path.posix.normalize(path.posix.join(path.posix.dirname(file.path), style.src))
      const resource = pack.files.find(entry => entry.path === sourcePath)
      if (!resource) { throw new Error(`Sass外部样式缺失：${sourcePath}`) }
      external.set(sourcePath, resource)
    }
  }
  const files = pack.files.filter(file => !external.has(file.path)).map(file => {
    if (!file.path.endsWith('.vue')) { return file }
    const parsed = vue.parse(file.content, { filename: file.path })
    if (parsed.errors.length) { throw new Error(`SFC解析失败：${file.path}:${parsed.errors[0]}`) }
    const edits = []
    for (const [index, style] of parsed.descriptor.styles.entries()) {
      if (!['scss', 'sass'].includes(style.lang)) { continue }
      const externalPath = style.src ? path.posix.normalize(path.posix.join(path.posix.dirname(file.path), style.src)) : null
      const originalStyle = externalPath ? external.get(externalPath).content : style.content
      const sourceUrl = new URL(`page-symbol-scss:${encodeURIComponent(file.path)}?style=${index}`)
      const result = sass.compileString(originalStyle, {
        syntax: style.lang === 'sass' ? 'indented' : 'scss', style: 'expanded', sourceMap: false, url: sourceUrl,
        importers: [{ canonicalize(url) { throw new Error(`Sass外部依赖未允许：${url}`) }, load() { throw new Error('不允许加载外部Sass资源') } }]
      })
      if (result.loadedUrls.some(url => url.href !== sourceUrl.href)) { throw new Error(`Sass读取了外部依赖：${file.path}`) }
      // 解析CSS节点，注释中的历史字体资源不构成实际请求；内嵌图片交给核心编译器再校验。
      const cssAst = vue.compileStyle({ source: result.css, filename: file.path, id: 'sass-resource-check' })
      if (cssAst.errors.length) { throw cssAst.errors[0] }
      const validateValue = value => {
        const resources = value.replace(/url\(\s*(?:"data:image\/(?:svg\+xml|png|jpeg|gif|webp|avif)[^"\\]*"|'data:image\/(?:svg\+xml|png|jpeg|gif|webp|avif)[^'\\]*'|data:image\/(?:png|jpeg|gif|webp|avif)[^\s)'"\\]*)\s*\)/gi, '')
        if (/@import\b|url\s*\(/i.test(resources)) { throw new Error(`Sass输出含资源引用，需专门适配：${file.path}`) }
      }
      cssAst.rawResult.root.walkDecls(declaration => validateValue(declaration.value))
      cssAst.rawResult.root.walkAtRules(rule => validateValue(`@${rule.name} ${rule.params}`))
      const openingStart = file.content.lastIndexOf('<style', style.loc.start.offset)
      const openingEnd = file.content.indexOf('>', openingStart) + 1
      const opening = file.content.slice(openingStart, openingEnd)
      let cssOpening = opening.replace(/\s+lang\s*=\s*(?:"(?:scss|sass)"|'(?:scss|sass)'|(?:scss|sass)(?=[\s>]))/i, '')
      if (style.src) { cssOpening = cssOpening.replace(/\s+src\s*=\s*(?:"[^"]*"|'[^']*')/i, '') }
      if (openingStart < 0 || cssOpening === opening) { throw new Error(`无法确认Sass语言属性：${file.path}`) }
      edits.push({ start: openingStart, end: openingEnd, text: cssOpening }, { start: style.loc.start.offset, end: style.loc.end.offset, text: '\n' + result.css + '\n' })
      transformations.push({ path: file.path, styleIndex: index, compiler: sass.info, original: { language: style.lang, source: originalStyle, sha256: sha256(originalStyle), ...(externalPath ? { externalPath } : {}) }, generated: { language: 'css', source: result.css, sha256: sha256(result.css) }, loadedUrls: result.loadedUrls.map(url => url.href), sourcePackageLanguageChanged: true })
    }
    let content = file.content
    for (const edit of edits.sort((a, b) => b.start - a.start)) { content = content.slice(0, edit.start) + edit.text + content.slice(edit.end) }
    return { ...file, content }
  })
  return { sourcePackage: { ...pack, files }, transformations }
}
