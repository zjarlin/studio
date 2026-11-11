<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ComponentLayer from '../../../../common/canvas-kernel/src/core/ComponentLayer.vue'
import {
  resolveSymbol,
  subscribeRegistry
} from '../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { normalizeSymbolConfig } from '../../../../common/canvas-kernel/src/plugin/config.mjs'
import {
  isHtmlSymbol,
  resolveSymbolHtml,
  resolveSymbolParts
} from '../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { htmlSymbolDataUrl } from '../../../../common/canvas-kernel/src/template/html-symbol.mjs'
import type { EventPayload, NodeDataRequest } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import { Ellipse, Group, Image as LeaferImage, Path, Rect, Text } from 'leafer-ui'
import { INDUSTRIAL_SYMBOLS, findSymbol, symbolPalette, type SymbolDefinition } from './catalog.mjs'
import { resolveSymbolComponent } from './symbol-components.mjs'
import { decorationBox } from './decoration.mjs'
import type { DrawingDecoration } from './decoration.d.mts'
import { PAGE_LAYOUT_CODES } from '../plugins/page-widgets/page-widgets.mjs'
import {
  canvasPalette,
  detectCanvasTheme,
  watchCanvasTheme
} from '../../../../common/canvas-kernel/src/theme/canvas-theme.mjs'
import CanvasSurface from '../../../../common/canvas-kernel/src/core/CanvasSurface.vue'
import {
  connectionPath,
  shapePath,
  type DrawingCommand,
  type DrawingNode,
  type DrawingShape,
  type DrawingScene
} from './scene.mjs'

// 画布底座只提供 App/world/editor/缩放/坐标与生命周期；图元与连线语义全部留在这里。
// 这是底座的第一个消费者，公开 props/emits/expose 与底座抽取前完全一致。
type CanvasSurfaceHandle = InstanceType<typeof CanvasSurface>

const props = withDefaults(
  defineProps<{
    scene: DrawingScene
    selectedId: string
    editing: boolean
    label: string
    catalog?: SymbolDefinition[]
    /** 运行态才画位号量程的填充刻度：设计态不画，避免把预览当成真实读数。 */
    showFill?: boolean
    /** 高亮图元（报警定位）：只画一层描边，不改节点状态也不写文档。 */
    highlightNode?: string
    /** 宿主注入的页面数据，按节点 ID 提供；页面控件只读消费。 */
    pageData?: Record<string, Record<string, unknown>>
    /** 自动适配策略：工作台铺满视口用 cover；显式「适应画布」仍回到 contain。 */
    fitMode?: 'contain' | 'cover' | 'width'
  }>(),
  {
    catalog: () => INDUSTRIAL_SYMBOLS,
    showFill: false,
    highlightNode: '',
    pageData: () => ({}),
    fitMode: 'contain'
  }
)
const emit = defineEmits<{
  event: [payload: EventPayload]
  select: [id: string]
  open: [id: string]
  change: [commands: DrawingCommand[]]
  request: [request: NodeDataRequest]
}>()
const canvas = ref<CanvasSurfaceHandle>()
// 画布自己画的底色/网格/标签读不到 CSS 变量，主题在这里跟随宿主（html 上的 light / dark）。
const theme = ref(detectCanvasTheme())
let stopThemeWatch = () => {}
onMounted(() => {
  stopThemeWatch = watchCanvasTheme((next) => {
    theme.value = next
  })
})
const viewport = ref({ x: 0, y: 0, scale: 1 })
const geometryVersion = ref(0)
const registryVersion = ref(0)
const unsubscribeRegistry = subscribeRegistry(() => registryVersion.value++)
const layoutCodes = new Set<string>(PAGE_LAYOUT_CODES)
// 全量可挂载组件节点：先算全量再分成「画布层」与「业务页层」两路，
// 否则先过滤会让 runtimeLayoutNodes 也拿到空集（两边都不渲染）。
const mountedNodes = computed(() => {
  void geometryVersion.value
  void registryVersion.value
  return props.scene.nodes.flatMap((node) => {
    // 运行态的隐藏对象连组件都不挂载；设计态挂载是为了能透过幽灵选中。
    if (node.runtimeHidden || (!props.editing && node.hidden)) return []
    // 两条来源共用一次挂载：
    // - 插件图元直接把 Vue 组件挂在插件定义上；
    // - 项目里的「组件图元」只存组件键，先查目录拿到定义，再解析宿主注册的实现。
    const pluginSymbol = resolveSymbol(node.symbol)
    // 目录查不到时 findSymbol 会抛错，而这里要「安静地不挂载」，所以先自己找一遍。
    const found = props.catalog?.find((item) => item.code === node.symbol)
    const registered = pluginSymbol?.component ? undefined : resolveSymbolComponent(found?.component?.key)
    const component = pluginSymbol?.component ?? registered
    if (!component) return []
    // 插件图元默认只在运行态挂载（设计态只用静态 parts，避免每拖一次就起一套业务组件）；
    // 页面级控件声明 previewComponent，组件图元本身就是所见即所得，两者设计态也预览，
    // 但设计态不接指针事件，节点的选择与拖拽仍由 Leafer 编辑器负责。
    const editable = props.editing
    if (editable && !registered && !pluginSymbol?.previewComponent) return []
    const symbol = pluginSymbol?.component ? pluginSymbol : found
    if (!symbol) return []
    const group = objects.get(node.id)
    return [
      {
        node: {
          ...node,
          config: normalizeSymbolConfig(node.symbol, node.config)
        },
        component,
        x: group?.x ?? node.x,
        y: group?.y ?? node.y,
        scale: group?.scaleX ?? node.scale,
        rotation: group?.rotation ?? node.rotation,
        width: symbol.width,
        height: symbol.height,
        data: props.pageData?.[node.id],
        interactive: !editable
      }
    ]
  })
})
const componentNodes = computed(() =>
  props.editing
    ? mountedNodes.value
    : mountedNodes.value.filter((item) => !layoutCodes.has(String(item.node.symbol)))
)
/** 运行态铺满容器的布局图元：与画布层同源，只是不走画布缩放。 */
const runtimeLayoutNodes = computed(() =>
  props.editing
    ? []
    : mountedNodes.value.filter((item) => layoutCodes.has(String(item.node.symbol)))
)
const renderDisposers: Array<() => void> = []
let renderGeneration = 0
let unmounted = false
function disposeRenderers() {
  // 先使旧回调失效，即使清理过程中抛错也不能再触发动作。
  renderGeneration++
  const errors: unknown[] = []
  const disposers = renderDisposers.splice(0).reverse()
  for (const dispose of disposers) {
    try {
      dispose()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length) {
    throw new AggregateError(errors, '清理图元渲染资源时发生错误')
  }
}
onBeforeUnmount(() => {
  unmounted = true
  stopThemeWatch()
  unsubscribeRegistry()
  disposeRenderers()
})
function dispatch(payload: EventPayload) {
  if (!unmounted && !props.editing) emit('event', payload)
}
// 底座持有的按 id 索引对象表；render 回调把同一实例交回，供 updateConnections/commitGeometry 读取。
let objects = new Map<string, Group>()
const connectors = new Map<string, Path>()

function nodeGeometry<T extends DrawingNode | DrawingShape>(node: T, group: Group) {
  return {
    ...node,
    x: group.x ?? node.x,
    y: group.y ?? node.y,
    scale: group.scaleX ?? node.scale,
    rotation: group.rotation || 0
  }
}

function updateConnections() {
  geometryVersion.value++
  const current = {
    ...props.scene,
    nodes: props.scene.nodes.map((node) => nodeGeometry(node, objects.get(node.id)!))
  }
  for (const line of current.connections) {
    connectors.get(line.id)?.set({ path: connectionPath(current, line, props.catalog) })
  }
}

function commitGeometry() {
  if (!props.editing) {
    return
  }
  const commands: DrawingCommand[] = []
  for (const node of [...props.scene.nodes, ...(props.scene.shapes ?? [])]) {
    const group = objects.get(node.id)
    if (!group) {
      continue
    }
    const geometry = nodeGeometry(node, group)
    const patch = {
      x: Math.round(geometry.x * 100) / 100,
      y: Math.round(geometry.y * 100) / 100,
      scale: Math.round(geometry.scale * 1000) / 1000,
      rotation: Math.round(geometry.rotation * 100) / 100
    }
    if (
      Object.entries(patch).some(
        ([key, value]) => Math.abs(node[key as keyof typeof patch] - value) > 0.0001
      )
    ) {
      commands.push({
        op: 'kind' in node ? 'updateShape' : 'update',
        id: node.id,
        patch
      })
    }
  }
  if (commands.length) {
    emit('change', commands)
  }
}

// 位号量程的填充刻度：在图元左侧画一条竖向刻度条，按比例从底部填充。
// 只画比例，不解释量程来源；无量程的节点没有该字段，因此不会出现假刻度。
function fillBar(node: { fillFraction?: number }, chrome: { track: string; accent: string }) {
  const fraction = node.fillFraction
  if (!props.showFill || typeof fraction !== 'number' || !Number.isFinite(fraction)) {
    return undefined
  }
  const ratio = Math.min(1, Math.max(0, fraction))
  const height = 96 * ratio
  const group = new Group({ x: 8, y: 16, hittable: false })
  group.add(new Rect({ width: 6, height: 96, fill: chrome.track }))
  if (height > 0) {
    group.add(new Rect({ width: 6, height, y: 96 - height, fill: chrome.accent }))
  }
  return group
}

// 装饰层：背景/边框/阴影先于图元本体添加，因此永远画在图元下面；
// 整体透明度写在 Group 上，连标签一起淡出，和导出 SVG 的 <g opacity> 保持一致。
// 编辑态的半透明倍数：隐藏对象仍要能点中，否则「隐藏」变成不可逆操作。
const GHOST_OPACITY = 0.25

function applyDecoration(
  group: Group,
  decoration: DrawingDecoration | undefined,
  width: number,
  height: number,
  ghost = false
) {
  if (!decoration) {
    if (ghost) group.opacity = GHOST_OPACITY
    return
  }
  const { opacity, rect } = decorationBox(decoration, width, height)
  if (rect) {
    group.add(
      new Rect({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        fill: rect.fill,
        stroke: rect.stroke,
        strokeWidth: rect.strokeWidth,
        cornerRadius: rect.cornerRadius,
        ...(rect.dashPattern ? { dashPattern: rect.dashPattern } : {}),
        ...(rect.shadow ? { shadow: rect.shadow } : {}),
        hittable: false
      })
    )
  }
  const effective = (opacity ?? 1) * (ghost ? GHOST_OPACITY : 1)
  if (effective !== 1) {
    group.opacity = effective
  }
}

// 底座负责重建守卫、编辑器取消/可见性与选中恢复；这里只负责图元与连线的实际绘制。
function draw() {
  const chrome = canvasPalette(theme.value)
  // 编辑态把图元移动/缩放限制在页面内；页面外没有网格，也不允许留下无网格的图元。
  const pageBounds = {
    x: 0,
    y: 0,
    width: props.scene.width,
    height: props.scene.height
  }
  const dragLimit = props.editing
    ? { dragBounds: pageBounds, dragBoundsType: 'outer' as const }
    : {}
  canvas.value?.render((world, registry) => {
    disposeRenderers()
    objects = registry
    world.clear()
    objects.clear()
    connectors.clear()
    world.add(
      new Rect({
        width: props.scene.width,
        height: props.scene.height,
        fill: chrome.canvasBg,
        hittable: false
      })
    )
    const grid: string[] = []
    for (let x = 0; x <= props.scene.width; x += 40) {
      grid.push(`M ${x} 0 L ${x} ${props.scene.height}`)
    }
    for (let y = 0; y <= props.scene.height; y += 40) {
      grid.push(`M 0 ${y} L ${props.scene.width} ${y}`)
    }
    world.add(
      new Path({
        path: grid.join(' '),
        stroke: chrome.grid,
        strokeWidth: 1,
        hittable: false
      })
    )
    // 网格只覆盖页面尺寸；工作区留白必须能看出是「页面外」，
    // 否则同色背景下网格在页面边缘突然消失，会被当成漏画。
    world.add(
      new Rect({
        width: props.scene.width,
        height: props.scene.height,
        stroke: chrome.pageBorder,
        strokeWidth: 1,
        strokeAlign: 'inside',
        hittable: false
      })
    )
    for (const line of props.scene.connections) {
      const connector = new Path({
        path: connectionPath(props.scene, line, props.catalog),
        stroke: chrome.accent,
        strokeWidth: 5,
        strokeJoin: 'round',
        hittable: false
      })
      connectors.set(line.id, connector)
      world.add(connector)
    }
    for (const shape of props.scene.shapes ?? []) {
      // runtimeHidden 是运行期产物（显示条件不成立），直接不画；
      // hidden 是设计态开关，编辑时保留半透明幽灵以便重新选中，运行态与导出则完全隐藏。
      if (shape.runtimeHidden || (!props.editing && shape.hidden)) {
        continue
      }
      const ghost = props.editing && shape.hidden === true
      const group = new Group({
        id: shape.id,
        x: shape.x,
        y: shape.y,
        scaleX: shape.runtimeScaleX ?? shape.scale,
        scaleY: shape.runtimeScaleY ?? shape.scale,
        rotation: shape.rotation,
        ...(shape.runtimeOrigin
          ? { around: { ...shape.runtimeOrigin, type: 'percent' as const } }
          : {}),
        ...dragLimit,
        editable: props.editing,
        hitChildren: false
      })
      // 形状的装饰作用于自身矩形：宽高即 shape.width/height，与导出共用同一份求值。
      applyDecoration(group, shape.decoration, shape.width, shape.height, ghost)
      const style = {
        width: shape.width,
        height: shape.height,
        fill: shape.fill === 'none' ? undefined : shape.fill,
        stroke: shape.stroke === 'none' ? undefined : shape.stroke,
        strokeWidth: shape.strokeWidth
      }
      const factories = {
        rectangle: () => new Rect(style),
        roundedRectangle: () =>
          new Rect({
            ...style,
            cornerRadius: Math.min(16, shape.width / 2, shape.height / 2)
          }),
        ellipse: () => new Ellipse(style),
        line: () =>
          new Path({
            path: shapePath(shape),
            stroke: style.stroke,
            strokeWidth: shape.strokeWidth
          }),
        sector: () => new Path({ path: shapePath(shape), ...style }),
        polygon: () => new Path({ path: shapePath(shape), ...style }),
        polyline: () =>
          new Path({
            path: shapePath(shape),
            stroke: style.stroke,
            strokeWidth: shape.strokeWidth
          }),
        bezier: () =>
          new Path({
            path: shapePath(shape),
            stroke: style.stroke,
            strokeWidth: shape.strokeWidth
          }),
        text: () =>
          new Text({
            text: shape.text,
            x: 0,
            y: 0,
            width: shape.width,
            height: shape.height,
            fontSize: shape.runtimeFontSize ?? shape.fontSize,
            textAlign: shape.runtimeTextAlignment ?? 'center',
            verticalAlign: 'middle',
            // 换行/裁剪/省略号已由共享排版模块决定并写进 text（含换行符），
            // 画布不再二次排版，避免两处字体度量不一致；这里只贴运行期算出的字号。
            textWrap: 'none',
            textOverflow: 'show',
            fill: style.fill
          })
      }
      group.add(factories[shape.kind]())
      objects.set(shape.id, group)
      world.add(group)
    }
    for (const node of props.scene.nodes) {
      if (node.runtimeHidden || (!props.editing && node.hidden)) {
        continue
      }
      const ghost = props.editing && node.hidden === true
      const palette = symbolPalette(node.state, theme.value)
      const colors = Object.fromEntries(
        Object.entries(palette).map(([key, value]) => [key, value === 'none' ? undefined : value])
      )
      const group = new Group({
        id: node.id,
        x: node.x,
        y: node.y,
        scaleX: node.runtimeScaleX ?? node.scale,
        scaleY: node.runtimeScaleY ?? node.scale,
        rotation: node.rotation,
        ...(node.runtimeOrigin
          ? { around: { ...node.runtimeOrigin, type: 'percent' as const } }
          : {}),
        ...dragLimit,
        editable: props.editing,
        hitChildren: false
      })
      const symbol = findSymbol(node.symbol, props.catalog)
      // 装饰先于命中区与图元本体：背景永远在最下面，命中区仍覆盖整个图元+标签。
      applyDecoration(group, node.decoration, symbol.width, symbol.height, ghost)
      group.add(
        new Rect({
          width: symbol.width,
          height: symbol.height + 26,
          fill: '#00000000'
        })
      )
      const runtime = {
        value: node.value,
        state: node.state,
        label: node.label,
        fillFraction: node.fillFraction,
        // 接口取值脚本的派生变量：模板/HTML 里按变量名直接引用。
        variables: node.variables
      }
      // HTML 图元：排版后截成 SVG 快照，再当一张图绘制——选择、拖拽、缩放、旋转
      // 与导出都走同一条图元路径，不需要给画布加第二套 DOM 叠层。
      if (isHtmlSymbol(symbol)) {
        const { html } = resolveSymbolHtml(symbol, node.config, runtime)
        const snapshot = html
          ? htmlSymbolDataUrl({
              html,
              width: symbol.width,
              height: symbol.height,
              palette: symbolPalette(node.state, theme.value)
            })
          : ''
        group.add(
          snapshot
            ? new LeaferImage({
                url: snapshot,
                x: 0,
                y: 0,
                width: symbol.width,
                height: symbol.height,
                objectFit: 'contain'
              })
            : new Rect({ width: symbol.width, height: symbol.height, fill: '#00000000' })
        )
      }
      // 模板图元按节点参数求值：同一份图元拖两次可以显示不同字号/水位/颜色。
      const parts = isHtmlSymbol(symbol)
        ? []
        : resolveSymbolParts(symbol, node.config, runtime).parts
      for (const part of parts) {
        if (part.image !== undefined) {
          group.add(
            new LeaferImage({
              url: part.image,
              x: part.x,
              y: part.y,
              width: part.width,
              height: part.height,
              objectFit: 'contain'
            })
          )
        } else if (part.text !== undefined) {
          group.add(
            new Text({
              text: part.text,
              x: 0,
              y: part.y! - part.fontSize!,
              width: 128,
              fontSize: part.fontSize,
              textAlign: 'center',
              fill: colors[part.fill ?? 'none']
            })
          )
        } else {
          group.add(
            new Path({
              path: part.d,
              fill: colors[part.fill ?? 'none'],
              stroke: colors[part.stroke!],
              strokeWidth: part.strokeWidth,
              strokeCap: 'round',
              strokeJoin: 'round'
            })
          )
        }
      }
      const bar = fillBar(node as { fillFraction?: number }, chrome)
      if (bar) {
        group.add(bar)
      }
      group.add(
        new Text({
          text: node.label,
          x: -16,
          y: 132,
          width: 160,
          fontSize: 13,
          textAlign: 'center',
          fill: chrome.label
        })
      )
      // 高亮描边画在图元下方，保证不遮挡图元本身的颜色与刻度。
      if (props.highlightNode && props.highlightNode === node.id) {
        group.add(
          new Rect({
            x: -6,
            y: -6,
            width: 140,
            height: 140,
            fill: '#00000000',
            stroke: chrome.highlight,
            strokeWidth: 3,
            cornerRadius: 6,
            hittable: false
          })
        )
      }
      const pluginSymbol = resolveSymbol(node.symbol)
      const renderer = pluginSymbol?.render
      if (renderer) {
        const generation = renderGeneration
        const renderedScene = props.scene
        const renderedEditing = props.editing
        const dispose = renderer({
          group,
          node: {
            ...node,
            config: normalizeSymbolConfig(node.symbol, node.config)
          },
          palette,
          editing: renderedEditing,
          dispatch: (payload) => {
            // 重画、退出运行态、切换图纸或注销插件后，异步回调立即失效。
            if (
              generation !== renderGeneration ||
              renderedScene !== props.scene ||
              renderedEditing ||
              resolveSymbol(node.symbol) !== pluginSymbol
            ) {
              return
            }
            dispatch({ ...payload, nodeId: node.id })
          }
        })
        if (dispose) renderDisposers.push(dispose)
      }
      objects.set(node.id, group)
      world.add(group)
    }
    geometryVersion.value++
  })
}

/** 与 ComponentLayer.listeners 同理：布局图元的事件必须按组件 emit 声明，否则被原生 DOM 事件吞掉。 */
function runtimeListeners(item: (typeof componentNodes.value)[number]) {
  return {
    onEvent: (payload: EventPayload) => dispatch({ ...payload, nodeId: item.node.id }),
    onRequest: (request: NodeDataRequest) =>
      emit('request', { ...request, nodeId: item.node.id, params: { ...request.params } })
  }
}

function fit() {
  canvas.value?.fit()
}

function zoom(factor: number) {
  canvas.value?.zoom(factor)
}

function point(clientX: number, clientY: number) {
  return canvas.value!.point(clientX, clientY)
}

watch(() => props.scene, draw)
watch(() => props.editing, draw)
watch(() => props.catalog, draw)
watch(registryVersion, draw)
// 高亮与填充刻度只影响展示，但需要重画才能看到变化。
watch(() => [props.highlightNode, props.showFill], draw)
// 宿主切主题（html 上的类变化）时重画，画布与 CSS 令牌同帧换色。
watch(theme, draw)
// 浮动工具条要按视口换算屏幕坐标；把 viewport 暴露出去，父层不必自己监听事件。
defineExpose({ fit, zoom, point, redraw: draw, viewport })
</script>

<template>
  <CanvasSurface
    ref="canvas"
    :width="scene.width"
    :height="scene.height"
    :editing="editing"
    :label="label"
    :selected-id="selectedId"
    :fit-mode="fitMode"
    @ready="draw"
    @event="dispatch"
    @viewport="viewport = $event"
    @select="(id) => emit('select', id)"
    @open="(id) => emit('open', id)"
    @reshape="updateConnections"
    @commit="commitGeometry"
  />
  <ComponentLayer
    v-if="componentNodes.length"
    :nodes="componentNodes"
    :viewport="viewport"
    :editing="editing"
    @event="dispatch"
    @request="emit('request', $event)"
  />
  <!--
    运行态的页面布局图元是「业务页」而不是画布预览：跟着 zoomLayer 走会被 fit 缩放，
    同一套 Element Plus 组件放在这里就比生成页小一圈（实测行高 36px vs 41px）。
    这里把它们从缩放里摘出来，按容器实际像素铺满——控件本身、配置、取数请求都不变，
    变化只有「谁来给这块区域定位」。
  -->
  <div v-if="runtimeLayoutNodes.length" class="runtime-page-layer">
    <div
      v-for="item in runtimeLayoutNodes"
      :key="item.node.id"
      class="runtime-page-node"
      :data-component-node="item.node.id"
      :data-component-symbol="item.node.symbol"
    >
      <component
        :is="item.component"
        :node="item.node"
        :config="item.node.config"
        :data="item.data"
        :editing="editing"
        v-bind="runtimeListeners(item)"
      />
    </div>
  </div>
</template>

<style scoped>
/* 运行态的页面布局图元：按容器像素铺满，不参与画布缩放与网格。 */
.runtime-page-layer {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  overflow: auto;
}
.runtime-page-node {
  flex: 1;
  min-height: 0;
}
</style>
