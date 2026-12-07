// Markdown：marked 解析 + DOMPurify 清理，带「编辑 / 下载修改版」。
import type { Viewer } from './contract.ts'
import { loadHighlight } from './highlight.ts'

const viewer: Viewer = async (container, file, helpers) => {
  const [{ marked }, { default: DOMPurify }, hljs] = await Promise.all([
    import('marked'),
    import('dompurify'),
    loadHighlight().catch(() => null),
  ])

  // marked v15 移除了旧的 `highlight` 选项，改为覆盖 code 渲染器。
  marked.use({
    gfm: true,
    breaks: false,
    renderer: {
      code({ text, lang }) {
        const language = lang && hljs?.getLanguage(lang) ? lang : null
        let html: string
        try {
          html = language
            ? hljs!.highlight(text, { language, ignoreIllegals: true }).value
            : (hljs?.highlightAuto(text).value ?? escapeHtml(text))
        } catch {
          html = escapeHtml(text)
        }
        return `<pre><code class="hljs${language ? ` language-${language}` : ''}">${html}</code></pre>`
      },
    },
  })

  const source = new TextDecoder('utf-8').decode(file.bytes)
  const wrapper = document.createElement('div')
  wrapper.className = 'preview-markdown'
  wrapper.style.cssText = 'display:flex;flex-direction:column;height:100%;min-height:0'

  const toolbar = document.createElement('div')
  toolbar.style.cssText =
    'display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #e5e7eb;flex:0 0 auto'
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.textContent = '编辑 Markdown'
  toggle.setAttribute('aria-pressed', 'false')
  const save = document.createElement('button')
  save.type = 'button'
  save.textContent = '下载修改版'
  const status = document.createElement('span')
  status.style.cssText = 'font-size:12px;opacity:.65'
  for (const button of [toggle, save]) {
    button.style.cssText =
      'padding:4px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;cursor:pointer;font-size:12px'
  }

  const body = document.createElement('div')
  body.style.cssText = 'flex:1 1 auto;min-height:0;display:flex;overflow:hidden'
  const editor = document.createElement('textarea')
  editor.setAttribute('aria-label', 'Markdown 源码')
  editor.spellcheck = false
  editor.value = source
  editor.hidden = true
  editor.style.cssText =
    'display:none;flex:1 1 50%;min-width:0;border:0;border-right:1px solid #e5e7eb;padding:16px;font-family:ui-monospace,monospace;font-size:13px;line-height:1.6;resize:none;outline:none'
  const article = document.createElement('article')
  article.className = 'markdown-body'
  article.style.cssText = 'flex:1 1 auto;min-width:0;overflow:auto;padding:20px 24px'

  const render = () => {
    article.innerHTML = DOMPurify.sanitize(marked.parse(editor.value) as string)
    for (const link of article.querySelectorAll('a')) {
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
    }
  }
  toggle.addEventListener('click', () => {
    editor.hidden = !editor.hidden
    editor.style.display = editor.hidden ? 'none' : 'block'
    toggle.setAttribute('aria-pressed', String(!editor.hidden))
    toggle.textContent = editor.hidden ? '编辑 Markdown' : '只看预览'
    if (!editor.hidden) editor.focus()
  })
  editor.addEventListener('input', () => {
    status.textContent = '草稿已保留 · 未下载'
    render()
  })
  save.addEventListener('click', () => {
    helpers.exportFile(file.name.replace(/\.(md|markdown|mdx)$/i, '') + '.md', editor.value, 'text/markdown;charset=utf-8')
  })

  toolbar.append(toggle, save, status)
  body.append(editor, article)
  wrapper.append(toolbar, body)
  container.replaceChildren(wrapper)
  render()
  return undefined
}

function escapeHtml(text: string): string {
  return text.replace(/[<>&]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[character] ?? character)
}

export default viewer
