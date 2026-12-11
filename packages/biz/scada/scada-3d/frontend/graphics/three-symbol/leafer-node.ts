import { Rect } from 'leafer-ui'
import type {
  CanvasPlugin,
  SymbolPart,
  SymbolRenderContext
} from '@zjarlin/canvas-kernel/plugin/types'
import { createThreeTankScene, type ThreeTankScene } from './scene.ts'

/**
 * 真正画进 Leafer 主画布的 Three.js 节点。
 *
 * 关键点：Three.js 先渲染到自己的离屏 canvas，Leafer 在 `__drawContent` 里
 * 同一帧 `drawImage` 到主画布。不要把 WebGL canvas 直接传给 Leafer `Image`：
 * `Image` 的公开数据只有 `url`，而且 WebGL 的绘制缓冲在合成后会被清空。
 *
 * 这是内部 `__drawContent` 扩展，不是公开 UI 类型；只在实验图元里使用。
 * 如果 Leafer 升级导致该方法变化，回退方案是用 `leafer-ui` 的 `Canvas` 节点
 * 作为中转：先 `context.drawImage(three.canvas)`，再 `node.paint()`。
 */
type LeaferDrawCanvas = {
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void
}

export class ThreeLeaferNode extends Rect {
  readonly three: ThreeTankScene

  constructor(three: ThreeTankScene, data: Record<string, unknown>) {
    super({ ...data, hittable: false })
    this.three = three
  }

  private paintThree(target: unknown) {
    const canvas = target as LeaferDrawCanvas
    const width = Math.max(1, Number(this.width))
    const height = Math.max(1, Number(this.height))
    if (Math.round(width) !== this.three.width || Math.round(height) !== this.three.height) {
      this.three.resize(width, height)
    }
    // 必须在 Leafer 的绘制调用里渲染：同一帧读取 WebGL canvas，不需要
    // `preserveDrawingBuffer`，也不会因为合成器清空缓冲而画出一张全透明图。
    this.three.render()
    const view = this.three.canvas
    canvas.drawImage(view, 0, 0, view.width, view.height, 0, 0, width, height)
  }

  // Rect 的默认渲染器走 `__drawFast`；只有声明 `__drawAfterFill` 的 Canvas 数据
  // 才会走 `__drawContent`，所以两个都覆写：前者负责当前版本，后者兜住升级。
  __drawFast(target: unknown) {
    this.paintThree(target)
  }

  __drawContent(target: unknown) {
    this.paintThree(target)
  }

  // 一旦节点带上 cornerRadius / fill 数组 / 阴影 / filter，Leafer 会改走
  // `UI.__draw` 的复杂分支，`__drawFast` 就不再被调用（见 leafer-ui 的
  // `__checkComplex`）。Three.js 没有 Leafer 可画的渲染路径，这里直接接管，
  // 否则「加了圆角就变空白」。
  __draw(target: unknown) {
    this.paintThree(target)
  }
}

export interface ThreeTankLeaferHandle {
  node: ThreeLeaferNode
  dispose: () => void
}

/** 创建一个 Leafer 节点并启动逐帧 `forceRender`；适合直接放进测试或自定义图元。 */
export function createThreeTankLeaferNode(options: {
  width?: number
  height?: number
  speed?: number
} = {}): ThreeTankLeaferHandle {
  const width = options.width ?? 260
  const height = options.height ?? 200
  const three = createThreeTankScene({
    width,
    height,
    speed: options.speed
  })
  const node = new ThreeLeaferNode(three, { width, height })
  let frame = 0
  let disposed = false
  const paint = () => {
    if (disposed) return
    node.forceRender()
    frame = requestAnimationFrame(paint)
  }
  frame = requestAnimationFrame(paint)
  return {
    node,
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(frame)
      node.remove()
      three.dispose()
    }
  }
}

const parts: SymbolPart[] = [
  { id: 'frame', d: 'M0 0H260V200H0Z', fill: 'body', stroke: 'outline', strokeWidth: 1 },
  { id: 'label', text: 'LEAFER × THREE', x: 130, y: 184, fontSize: 11, fill: 'outline' }
]

/**
 * `render` 路径的图元：宿主在 Leafer Group 里得到的是一棵普通场景节点，
 * 因此选择、拖拽、缩放仍归 Leafer 编辑器；导出 SVG 时只能拿到静态 parts。
 */
export function renderThreeTankSymbol({ group, node }: SymbolRenderContext) {
  const speed = Number(node.config?.speed ?? 1)
  const handle = createThreeTankLeaferNode({
    width: 260,
    height: 200,
    speed: Number.isFinite(speed) ? Math.max(0, speed) : 1
  })
  group.add(
    new Rect({
      width: 260,
      height: 200,
      fill: '#07121c',
      cornerRadius: 10,
      hittable: false
    })
  )
  group.add(handle.node)
  return handle.dispose
}

export const THREE_TANK_LEAFER_SYMBOL: CanvasPlugin['symbols'][number] = {
  id: 'three-tank-leafer',
  name: 'Three.js 罐体（Leafer 原生）',
  category: '演示图元',
  width: 260,
  height: 200,
  parts,
  ports: [],
  render: renderThreeTankSymbol,
  properties: [
    { key: 'speed', label: '叶轮转速倍率', kind: 'number', default: 1, group: '动画' }
  ]
}

export const THREE_TANK_LEAFER_PLUGIN: CanvasPlugin = {
  id: 'three-tank-leafer',
  symbols: [THREE_TANK_LEAFER_SYMBOL]
}
