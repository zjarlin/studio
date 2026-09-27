import type { ScadaSvgElement } from '../types/scada'

export interface SvgElementInfo {
  elementId: string
  tagName: string
  label: string
}

const SVG_NS = 'http://www.w3.org/2000/svg'

export function createEmptySvg(width = 1920, height = 1080): string {
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect id="background" x="0" y="0" width="${width}" height="${height}" fill="transparent" data-scada-id="background" />
</svg>`
}

export function ensureSvgIds(svg: string): string {
  if (!svg.trim()) return svg
  const parser = new DOMParser()
  const document = parser.parseFromString(svg, 'image/svg+xml')
  const root = document.documentElement
  if (!root || root.nodeName === 'parsererror') return svg
  let index = 0
  const walk = (node: Element) => {
    if (node !== root) {
      let id = node.getAttribute('data-scada-id') || node.getAttribute('id')
      if (!id) {
        id = `element-${++index}`
        node.setAttribute('data-scada-id', id)
      } else {
        node.setAttribute('data-scada-id', id)
      }
    }
    Array.from(node.children).forEach(walk)
  }
  walk(root)
  return new XMLSerializer().serializeToString(root)
}

export function listSvgElements(svg: string): SvgElementInfo[] {
  if (!svg.trim()) return []
  const parser = new DOMParser()
  const document = parser.parseFromString(svg, 'image/svg+xml')
  const root = document.documentElement
  if (!root || root.nodeName === 'parsererror') return []
  const result: SvgElementInfo[] = []
  root.querySelectorAll('[data-scada-id]').forEach((element) => {
    const elementId = element.getAttribute('data-scada-id') || ''
    if (!elementId) return
    result.push({
      elementId,
      tagName: element.tagName.toLowerCase(),
      label: element.getAttribute('aria-label') || elementId
    })
  })
  return result
}

export function mergeElementBindings(
  svg: string,
  existing: ScadaSvgElement[]
): ScadaSvgElement[] {
  const byId = new Map(existing.map((element) => [element.elementId, element]))
  return listSvgElements(svg).map((info) => {
    const previous = byId.get(info.elementId)
    return {
      elementId: info.elementId,
      name: previous?.name || info.label,
      svg: '',
      dataBindings: previous?.dataBindings || [],
      eventBindings: previous?.eventBindings || [],
      styleBindings: previous?.styleBindings || []
    }
  })
}

export function collectElementText(svg: string, elementId: string): string {
  const parser = new DOMParser()
  const document = parser.parseFromString(svg, 'image/svg+xml')
  const element = document.querySelector(`[data-scada-id="${CSS.escape(elementId)}"]`)
  return element?.textContent || ''
}
