/**
 * CAD 工作台的工具条：图层开关、文字搜索与定位。
 *
 * 这些操作全部作用在已生成的 SVG 上，**不重新解析图纸** —— 图纸常达十几万实体，
 * 每切一次图层就重画一次会让页面卡死。
 *
 * `navigation.reset()` 是 `dwg.ts` 里平移缩放闭包暴露的唯一复位入口：
 * 「显示全图」与「定位到搜索命中」都要先回到基准变换，再叠自己的 viewBox。
 */
export interface CadNavigation {
  (): void
  reset(): void
}

export function cadTools(svg: SVGSVGElement, navigation: CadNavigation): HTMLElement {
  const toolbar = document.createElement('div')
  toolbar.className = 'preview-toolbar'
  toolbar.style.cssText =
    'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid #d7dee5;background:#fff'
  const buttonStyle =
    'padding:4px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;cursor:pointer;font-size:12px'

  const originalBox = svg.getAttribute('viewBox')
  const fit = document.createElement('button')
  fit.type = 'button'
  fit.textContent = '显示全图'
  fit.style.cssText = buttonStyle
  fit.addEventListener('click', () => {
    navigation.reset()
    if (originalBox !== null) svg.setAttribute('viewBox', originalBox)
  })

  const search = document.createElement('input')
  search.type = 'search'
  search.placeholder = '找文字或数字…'
  search.setAttribute('aria-label', '图纸文字搜索')
  search.style.cssText = 'padding:4px 8px;border:1px solid #d1d5db;border-radius:6px;font-size:12px;min-width:180px'

  const next = document.createElement('button')
  next.type = 'button'
  next.textContent = '下一个'
  next.style.cssText = buttonStyle

  const count = document.createElement('span')
  count.style.cssText = 'font-size:12px;opacity:.7'

  let matches: SVGTextElement[] = []
  let position = -1
  const texts = [...svg.querySelectorAll('text')]

  const update = (): void => {
    for (const text of texts) text.classList.remove('cad-match', 'cad-active-match')
    const query = search.value.trim().toLocaleLowerCase()
    matches = query === ''
      ? []
      : texts.filter(
          (text) =>
            (text.textContent ?? '').toLocaleLowerCase().includes(query) &&
            (text.parentElement?.style.display ?? '') !== 'none',
        )
    position = -1
    for (const text of matches) text.classList.add('cad-match')
    count.textContent = query === '' ? '' : `找到 ${matches.length} 处`
  }

  const locateNext = (): void => {
    if (matches.length === 0) return
    for (const text of matches) text.classList.remove('cad-active-match')
    position = (position + 1) % matches.length
    const text = matches[position]!
    text.classList.add('cad-active-match')
    if (!('getBBox' in text)) return
    const box = text.getBBox()
    const matrix = text.transform.baseVal.consolidate()?.matrix
    const corners = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ].map(([x, y]) => (matrix === undefined ? { x: x!, y: y! } : (() => {
      const transformed = svg.createSVGPoint()
      transformed.x = x!
      transformed.y = y!
      const result = transformed.matrixTransform(matrix)
      return { x: result.x, y: result.y }
    })()))
    const x = Math.min(...corners.map((item) => item.x))
    const y = Math.min(...corners.map((item) => item.y))
    const width = Math.max(box.width * 4, box.height * 12, 1)
    const height = Math.max((width * svg.clientHeight) / (svg.clientWidth || 1), box.height * 6)
    navigation.reset()
    svg.setAttribute(
      'viewBox',
      `${x + box.width / 2 - width / 2} ${y + box.height / 2 - height / 2} ${width} ${height}`,
    )
    count.textContent = `${position + 1} / ${matches.length}`
  }

  search.addEventListener('input', update)
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      locateNext()
    }
  })
  next.addEventListener('click', locateNext)

  const layers = document.createElement('details')
  layers.className = 'cad-layers'
  const summary = document.createElement('summary')
  const groups = [...svg.querySelectorAll<SVGGElement>('g[data-layer]')]
  const names = [...new Set(groups.map((group) => group.getAttribute('data-layer') ?? '0'))].sort()
  summary.textContent = `图层：${names.length}`
  const choices = document.createElement('div')
  choices.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;padding:6px 0;max-width:640px'
  for (const name of names) {
    const label = document.createElement('label')
    label.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:12px'
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = true
    checkbox.setAttribute('aria-label', `图层 ${name}`)
    checkbox.addEventListener('change', () => {
      for (const group of groups.filter((group) => group.getAttribute('data-layer') === name)) {
        group.style.display = checkbox.checked ? '' : 'none'
      }
      update()
    })
    label.append(checkbox, document.createTextNode(name))
    choices.append(label)
  }
  layers.append(summary, choices)
  toolbar.append(fit, layers, search, next, count)
  return toolbar
}
