/**
 * DWG / DXF：在浏览器内解析并画成 SVG。
 *
 * ## 解析路径
 * - **DXF**（扩展名，或内容像 DXF）：`dxf.ts`（dxf-parser），再交给 `dwg-render.ts`。
 * - **DWG**：`@mlightcad/libredwg-web` 的 WASM（GPL-3.0）解出 `DwgDatabase`。
 *
 * 为什么要看内容而不是只看扩展名：图纸由各种 CAD 导出，重命名成 `.dwg` 的 DXF
 * 很常见；直接喂给 libredwg 会得到「版本识别失败」这种误导性错误。
 *
 * ## WASM 的定位方式
 *
 * 旧插件从 `document.baseURI` 拼固定文件名（靠构建脚本把 `.wasm` 复制到入口同级）。
 * 这里改成 Vite 的 `?url`：dev 期走 `/@fs/…`，build 期落进 `assets/` 并带内容哈希，
 * 不需要任何复制脚本，也不会因为页面挂在子路径下而 404。
 *
 * ## 一个实例，坏了就重建
 *
 * 初始化约 50ms，值得复用。但 libredwg 遇到个别不受支持的图纸会触发 WASM abort
 * 并让实例进入不可用状态 —— 失败后立刻丢弃，保证一个坏文件不影响后续文件。
 */
import type { Viewer } from './contract.ts'
import { renderDatabase } from './dwg-render.ts'
import { parseDxf } from './dxf.ts'
import { cadTools, type CadNavigation } from './cad-tools.ts'

interface LibreDwgInstance {
  dwg_read_data(source: ArrayBuffer, type: number): number
  convert(pointer: number): unknown
  dwg_free(pointer: number): void
}

interface LibreDwgModule {
  LibreDwg: {
    createByWasmInstance(module: unknown): LibreDwgInstance
    instance: LibreDwgInstance | undefined
  }
  createModule(options: { locateFile: (name: string) => string }): Promise<unknown>
}

let instancePromise: Promise<LibreDwgInstance> | undefined

async function loadLibreDwg(): Promise<LibreDwgInstance> {
  if (instancePromise === undefined) {
    instancePromise = (async () => {
      const [{ LibreDwg, createModule }, { default: wasmUrl }] = await Promise.all([
        import('@mlightcad/libredwg-web') as unknown as Promise<LibreDwgModule>,
        import('@mlightcad/libredwg-web/wasm/libredwg-web.wasm?url') as unknown as Promise<{ default: string }>,
      ])
      const module = await createModule({ locateFile: () => wasmUrl })
      const instance = LibreDwg.createByWasmInstance(module)
      // 让库自己的静态字段指向同一个实例：内部辅助方法要用它。
      LibreDwg.instance = instance
      return instance
    })().catch((error: unknown) => {
      instancePromise = undefined
      throw new Error(`DWG 解析引擎加载失败：${error instanceof Error ? error.message : String(error)}`)
    })
  }
  return instancePromise
}

/** 复用一个 WASM 实例；解析失败后立即丢弃，下次重建。 */
async function withLibreDwg<T>(work: (instance: LibreDwgInstance) => T): Promise<T> {
  const instance = await loadLibreDwg()
  try {
    return work(instance)
  } catch (error) {
    instancePromise = undefined
    throw error
  }
}

/**
 * 缩放与平移：滚轮以指针为锚点缩放，拖动平移。变换只作用在 SVG 上，
 * 所以 `cadTools` 里的 viewBox 定位可以与之叠加。
 */
function attachNavigation(svg: SVGSVGElement): CadNavigation {
  let scale = 1
  let x = 0
  let y = 0
  let dragging = false
  let lastX = 0
  let lastY = 0

  svg.style.transformOrigin = '0 0'
  svg.style.cursor = 'grab'
  const apply = (): void => {
    svg.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
  }
  apply()

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const next = Math.min(80, Math.max(0.05, scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15)))
    const ratio = next / scale
    const rect = svg.parentElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 }
    const px = event.clientX - rect.left
    const py = event.clientY - rect.top
    // 保持指针下的图形位置不变。
    x = px - ratio * (px - x)
    y = py - ratio * (py - y)
    scale = next
    apply()
  }
  const onDown = (event: PointerEvent): void => {
    dragging = true
    lastX = event.clientX
    lastY = event.clientY
    svg.style.cursor = 'grabbing'
  }
  const onMove = (event: PointerEvent): void => {
    if (!dragging) return
    x += event.clientX - lastX
    y += event.clientY - lastY
    lastX = event.clientX
    lastY = event.clientY
    apply()
  }
  const onUp = (): void => {
    dragging = false
    svg.style.cursor = 'grab'
  }

  svg.addEventListener('wheel', onWheel, { passive: false })
  svg.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)

  const detach = (): void => {
    svg.removeEventListener('wheel', onWheel)
    svg.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  const navigation = detach as CadNavigation
  navigation.reset = () => {
    scale = 1
    x = 0
    y = 0
    apply()
  }
  return navigation
}

const viewer: Viewer = async (container, file, helpers) => {
  const isDxf = file.extension === 'dxf' || looksLikeDxf(file.bytes)
  let database: unknown = null
  if (isDxf) {
    try {
      database = parseDxf(new TextDecoder('utf-8').decode(file.bytes))
    } catch (error) {
      console.warn('[file-preview] DXF 解析失败，尝试按 DWG 读取', error)
      database = null
    }
  }
  // 其余情况（以及被误命名的 DXF）走 libredwg 的 DWG 读取器。
  if (database === null) {
    try {
      database = await withLibreDwg((libredwg) => {
        const source = file.bytes.slice().buffer
        // 1 = `Dwg_File_Type.DWG`（包的类型声明没导出这个枚举，值在 0.8.8 稳定）。
        const pointer = libredwg.dwg_read_data(source, 1)
        if (!pointer) return null
        try {
          return libredwg.convert(pointer)
        } finally {
          libredwg.dwg_free(pointer)
        }
      })
    } catch (error) {
      console.warn('[file-preview] DWG 解析失败', error)
      database = null
    }
  }
  if (database === null) {
    const version = readVersion(file.bytes)
    throw new Error(
      `图纸解析失败（识别版本 ${version === '' ? '未知' : version}）：文件可能损坏，或版本超出内置解析引擎支持范围`,
    )
  }

  const result = renderDatabase(database as Parameters<typeof renderDatabase>[0])

  const header = (database as { header?: { ACADVER?: unknown } }).header
  const version = typeof header?.ACADVER === 'string' && header.ACADVER !== '' ? header.ACADVER : readVersion(file.bytes)
  const layers = ((database as { tables?: { LAYER?: { entries?: unknown[] } } }).tables?.LAYER?.entries ?? []).length
  const notes = [`实体 ${result.entityCount} 个`, `图层 ${layers} 个`]
  if (version !== '') notes.push(version)
  if (result.skipped > 0) {
    const types = result.skippedTypes.length > 0 ? `（${result.skippedTypes.join('、')}）` : ''
    notes.push(`跳过 ${result.skipped} 个暂不支持的实体${types}`)
  }
  helpers.report(`已解析 ${file.extension.toUpperCase()} 图纸 · ${notes.join(' · ')}`)

  /**
   * 三层的定位方式是有意写成这样的（实测过一次「图纸画在可视区外面」）：
   *
   * - `viewport` 是 flex 子项，高度由父容器决定（`min-height:0` 才允许被压缩）；
   * - `host` **绝对定位**撑满 viewport。如果它只是 `height:100%`，那 SVG 的
   *   `height="100%"` 会沿着「host → viewport → workbench」一路回溯，而这几层
   *   都没有确定高度（workbench 是 `height:100%` 但父级是 `flex:1` 的舞台），
   *   于是 SVG 改按 viewBox 宽高比撑出一个 986×986 的盒子，图形落在 1137px 处 ——
   *   可视区只有 746px 高，屏幕上就是一片空白。
   * - 绝对定位让百分比只有一个解，`inset:0` 直接与 flex 高度对齐。
   */
  const viewport = document.createElement('div')
  viewport.style.cssText =
    'position:relative;flex:1 1 auto;min-height:0;overflow:hidden;background:#fff'
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;inset:0;overflow:hidden'
  host.innerHTML = result.svg
  viewport.append(host)
  const workbench = document.createElement('div')
  workbench.className = 'cad-workbench'
  workbench.style.cssText = 'display:flex;flex-direction:column;height:100%;min-height:0'
  workbench.append(viewport)
  container.replaceChildren(workbench)

  const svg = host.querySelector('svg')
  if (svg === null) throw new Error('图纸渲染结果不含 SVG')
  // 图纸尺寸常达数百万用户单位，直接作为 width/height 会把 SVG 撑到画布之外，
  // 可视区只剩空白。改为占满容器并交给 viewBox 等比缩放，缩放/平移在此基础上叠加。
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  svg.style.display = 'block'
  svg.style.width = '100%'
  svg.style.height = '100%'
  const navigation = attachNavigation(svg)
  const tools = cadTools(svg, navigation)
  workbench.prepend(tools)

  // 命中高亮的 CSS 只有这里要，跟渲染器一起进场，不污染全局样式表。
  const style = document.createElement('style')
  style.textContent =
    '.cad-match{fill:#0f766e!important}' +
    '.cad-active-match{fill:#b91c1c!important;font-weight:700}'
  workbench.prepend(style)

  return () => {
    navigation()
    style.remove()
  }
}

/** DXF 以分组码文本开头，据此容忍扩展名与实际内容不一致的文件。 */
function looksLikeDxf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 512))
  return /^\s*0\s*\r?\nSECTION/m.test(head) || /^\s*999\s*\r?\n/.test(head)
}

/** DWG 头部固定带 `AC10xx` 版本号，用于给出可读的错误提示。 */
function readVersion(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 6))
  return /^AC10\d\d$/.test(head) ? head : ''
}

export default viewer
