<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { HTML_LIVE_MESSAGE, HTML_LIVE_REPLY } from '../template/html-symbol.mjs'
import { CANVAS_EVENT_TYPES } from '../events/event-map.mjs'
import type { CanvasEventType } from '../events/event-map.mjs'
import type { EventPayload, NodeDataRequest } from '../plugin/types.d.mts'

import { createHtmlApiBridge, type HtmlApiInvoker, type HtmlFileSaver, type HtmlApiUploader } from './html-api-bridge'
import { createHtmlAuthBridge, type HtmlHostAuthPort } from './html-auth-bridge'
import { createHtmlRouterBridge, type HtmlRouteNavigator } from './html-router-bridge'
import { createHtmlPermissionBridge, type HtmlPermissionCheck } from './html-permission-bridge'
import { createHtmlStorageBridge } from './html-storage-bridge'
import type { HtmlHostStoragePort, HtmlStorageScope } from './html-storage'
import { createSourceDrawable } from './source-drawable'

const KNOWN_EVENTS = new Set<string>(CANVAS_EVENT_TYPES)
// 与 `NodeDataRequest['kind']` 逐条对齐：图元发来的请求类型必须落在宿主认识的这几种上，
// 否则宿主侧没有对应处理器（表单提交、列表查询…），悄悄透传只会变成「点了没反应」。
const KNOWN_REQUESTS = new Set<string>(['query', 'refresh', 'select', 'reset', 'action', 'category', 'submit'])

// 带 `<script>` 的 HTML 图元的运行态层。
//
// 为什么必须是 iframe：SVG 当 `<img>` 载入时浏览器禁用脚本，canvas 只做光栅化；
// `innerHTML` 注入的 `<script>` 也不执行。要真正跑脚本，只有独立浏览上下文这一条路。
// 与静态快照的分工是「显示分开、几何共用」：位置/缩放/旋转仍由画布层决定（下面这层
// 只做同样的 transform），所以选择、拖拽、吸附、导出与其它图元完全一致。
//
// iframe **不设 `sandbox`**：图元源码是平台作者写的可信前端代码（与 SFC playground
// 同一定位），作者要能读 `window.parent`、调宿主已登录的接口、用真正的
// `localStorage`。边界交给「谁能编辑图元」，而不是浏览器策略。
const props = defineProps<{
  items: Array<{
    /** 画布节点 id，用于事件回传与定位。 */
    id: string
    /** 完整文档（已带桥接脚本与运行时），直接进 `srcdoc`。 */
    document: string
    /** 推给图元脚本的运行态数据（读数 / 状态 / 主题）。 */
    payload: Record<string, unknown>
    x: number
    y: number
    scale: number
    scaleX?: number
    scaleY?: number
    rotation: number
    width: number
    height: number
    /**
     * iframe 自身的框与相对图元盒子的缩放。
     *
     * 整页源码的 iframe 必须真的按设计视口（1440×900）开，脚本里的
     * `matchMedia('(max-width:660px)')`/`innerWidth` 才和设计态一致；
     * 之后由外层元素缩进图元盒子。普通片段就是图元盒子本身（scale=1）。
     */
    frame: { width: number; height: number; scale: number; x: number; y: number }
  }>
  viewport: { x: number; y: number; scale: number }
  editing: boolean
  invokeApi?: HtmlApiInvoker
  saveFile?: HtmlFileSaver
  uploadApi?: HtmlApiUploader
  /** 宿主 Router 的受限导航入口；守卫、认证和真实匹配不进入沙箱。 */
  navigateSourceRoute?: HtmlRouteNavigator
  /** 宿主鉴权的只读元数据与切租户端口；令牌和原生 Storage 不在此接口上。 */
  hostAuth?: HtmlHostAuthPort
  /** 按宿主租户、画面文档和图元节点隔离的 Storage 持久化端口。 */
  hostStorage?: HtmlHostStoragePort
  /** 宿主计算作用域；沙箱请求不能提交或覆盖该值。 */
  storageScope?: (node: string) => HtmlStorageScope | undefined
  /**
   * 宿主权限判定（`@zjarlin/ui-ports/host` 的 `checkPermi`）。
   *
   * 页面控件在组件形态里直接调它做按钮/行内动作门控；进了 iframe 就没有端口了，
   * 只读桥把「这些权限码有没有命中」这一个问题转给宿主现算，判定函数本身不下放。
   */
  permission?: HtmlPermissionCheck
  contextKey?: string | number
  renderer?: 'auto' | 'dom'
  /** 显式逐帧动画；默认由 DOM、输入、焦点和尺寸变化触发绘制。 */
  continuous?: boolean
  /**
   * 画布级共享状态：其它图元的当前值，按节点 id 索引。
   *
   * 每个图元脚本都能读到整张画布的运行态，而不只是自己那一个读数——
   * 这是「一个 HTML 图元要读别的图元」的唯一通路。按 id 索引而不是拍平成字段，
   * 是因为 id 里可能有连字符/中文，拍平会撞名。
   */
  peers?: Record<string, unknown>
}>()
const emit = defineEmits<{
  event: [payload: EventPayload]
  /**
   * 指针在 iframe 里发生。坐标是**相对图元左上角**的本地像素，
   * 画布层负责换算成世界坐标：这里拿不到 Leafer 的 world 节点。
   */
  pointer: [payload: { id: string; type: string; local: { x: number; y: number } }]
  /** 图元主动发起的数据请求（`scada.emitRequest`）；设计态不转发。 */
  request: [request: NodeDataRequest]
  /**
   * 图元自报尺寸（`scada.setSize(width, height)`）：内容随参数伸缩的图元
   * （如顶部菜单）在挂载后按实际项数重算，宿主据此写回节点宽高。
   */
  resize: [payload: { id: string; width: number; height: number }]
}>()

const frames = new Map<string, HTMLIFrameElement>()
const canvases = new Map<string, HTMLCanvasElement>()
const renderers = ref<Record<string, string>>({})
const drawable = createSourceDrawable({
  frame: id => frames.get(id), canvas: id => canvases.get(id),
  changed: (id, reason) => { renderers.value[id] = reason }
})
function configureSource(id: string) { drawable.configure(id, props.renderer !== 'dom', props.continuous) }
watch(() => [props.renderer, props.continuous], () => props.items.forEach(item => configureSource(item.id)))
const apiBridge = createHtmlApiBridge({
  frame: (id) => frames.get(id), invoke: () => props.invokeApi, upload: () => props.uploadApi, saveFile: () => props.saveFile, enabled: () => !props.editing
})
const routerBridge = createHtmlRouterBridge({
  frame: (id) => frames.get(id),
  navigate: () => props.navigateSourceRoute,
  enabled: () => !props.editing
})
const authBridge = createHtmlAuthBridge({
  frame: (id) => frames.get(id),
  auth: () => props.hostAuth,
  enabled: () => !props.editing
})
const storageBridge = createHtmlStorageBridge({
  frame: (id) => frames.get(id),
  storage: () => props.hostStorage,
  scope: (id) => props.storageScope?.(id),
  enabled: () => !props.editing
})
const permissionBridge = createHtmlPermissionBridge({
  frame: (id) => frames.get(id),
  permission: () => props.permission,
  enabled: () => !props.editing
})
watch(() => props.editing, () => {
  apiBridge.cancelNode(undefined, '运行模式已改变')
  routerBridge.cancelNode(undefined, '运行模式已改变')
  authBridge.cancelNode(undefined, '运行模式已改变')
  storageBridge.cancelNode(undefined, '运行模式已改变')
}, { flush: 'sync' })
watch(() => props.navigateSourceRoute, () => routerBridge.cancelNode(undefined, '宿主路由入口已改变'), { flush: 'sync' })
watch(() => props.hostAuth, () => authBridge.cancelNode(undefined, '宿主鉴权入口已改变'), { flush: 'sync' })
watch([() => props.hostStorage, () => props.storageScope], () => storageBridge.cancelNode(undefined, '宿主存储入口已改变'), { flush: 'sync' })
/** 图元脚本报 ready 之前推的消息会丢，先按节点排队，就绪后一次性补发。 */
const ready = ref(new Set<string>())
const contextEpoch = ref(0)
// 身份边界必须销毁旧应用，不能只清HTTP：Vue私有状态也可能含上一用户的数据和权限。
watch(() => props.contextKey, () => {
  apiBridge.cancelNode(undefined, '身份已改变')
  routerBridge.cancelNode(undefined, '身份已改变')
  authBridge.cancelNode(undefined, '身份已改变')
  storageBridge.cancelNode(undefined, '身份已改变')
  for (const id of frames.keys()) drawable.remove(id)
  frames.clear()
  ready.value = new Set()
  renderers.value = {}
  contextEpoch.value++
}, { flush: 'sync' })

function bind(element: HTMLIFrameElement | null, id: string) {
  if (element) frames.set(id, element)
  else {
    apiBridge.cancelNode(id, '图元已卸载')
    routerBridge.cancelNode(id, '图元已卸载')
    authBridge.cancelNode(id, '图元已卸载')
    storageBridge.cancelNode(id, '图元已卸载')
    drawable.remove(id)
    frames.delete(id)
  }
}

/**
 * `postMessage` 走结构化克隆，而 Vue 的响应式对象是 Proxy —— 直接传会抛
 * `DataCloneError`。所以必须先转成纯数据，再发。
 *
 * 同时这里要容忍循环引用与函数：图元作者常把整个 state 对象丢过来，
 * 里面的 `setInterval` 句柄 / DOM 引用都不能克隆。宁可丢掉这几项，
 * 也不能让整个推送失败（失败就表现为「读数不动」且只在 console 里有痕迹）。
 */
function toCloneable(value: unknown): Record<string, unknown> {
  try {
    const data = JSON.parse(JSON.stringify(value ?? {}))
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

// 图元自报的尺寸（`scada.setSize`）：桥返回给 iframe 的是组件自己的布局像素，
// 画布层用的盒子 = 布局宽高 × 缩放（设计态的 scale 也吃），取整避免小数像素抖成 1px 缝。
// Vue 的响应式会追踪这里读到的条目；只有声明 `scada.setSize` 的图元才会走到。
const reportedSize = reactive(new Map<string, { width: number; height: number }>())
function sizeOf(item: { id: string; width: number; height: number; scale: number; scaleX?: number; scaleY?: number }) {
  const size = reportedSize.get(item.id)
  if (!size) return { width: item.width, height: item.height }
  // 自报尺寸按图元原来的缩放/翻转一起换算：节点几何仍保留自报前的宽高与缩放。
  return {
    width: Math.max(1, Math.round(size.width * Math.abs(item.scaleX ?? item.scale))),
    height: Math.max(1, Math.round(size.height * Math.abs(item.scaleY ?? item.scale)))
  }
}
function reportSize(id: string, width: number, height: number) {
  const item = props.items.find((entry) => entry.id === id)
  if (!item) return
  reportedSize.set(id, { width, height })
  // 写回节点的是组件自报的布局尺寸（不乘缩放）：节点几何里 scale 会把它放大到画布上。
  emit('resize', { id, width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
}

function push(item: { id: string; payload: Record<string, unknown> }) {
  const frame = frames.get(item.id)
  if (!frame?.contentWindow || !ready.value.has(item.id)) return
  try {
    const payload = toCloneable(item.payload)
    // 共享状态一并推过去：图元脚本读 `scada.latest.peers['别的节点id']`。
    // 传的是整份快照而不是增量——沙箱里没有可靠的「版本落后」判断，
    // 少推一次就永久错位，而快照最多也就几十个节点。
    if (props.peers) payload.peers = toCloneable(props.peers)
    frame.contentWindow.postMessage({ channel: HTML_LIVE_MESSAGE, payload }, '*')
  } catch (error) {
    console.warn(`[canvas] HTML 图元「${item.id}」的数据推送失败：`, error)
  }
}

/** 在宿主 URL 提交前询问每个已就绪的图元；任一拒绝或超时都阻止整次导航。 */
async function confirmSourceRoute(value: unknown): Promise<boolean> {
  if (props.editing) return true
  const targets = props.items.filter(item => ready.value.has(item.id)).map(item => item.id)
  const results = await Promise.all(targets.map(id => routerBridge.confirmNode(id, value)))
  return results.every(Boolean)
}

// 数据变化只发消息、不重载文档：重载会把作者的动画与状态清零。
watch(
  () => props.items.map((item) => item.payload),
  () => props.items.forEach(push),
  { deep: true }
)

// 别的图元变了也要推给自己：只监听自己的 payload 会让「读邻居」永远是首帧值。
watch(
  () => props.peers,
  () => props.items.forEach(push),
  { deep: true }
)

function onMessage(event: MessageEvent) {
  const data = event.data
  if (!data || data.channel !== HTML_LIVE_REPLY) return
  // 只认本层自己的 iframe，避免把页面里其它沙箱（例如图元预览）的消息当成节点事件。
  const id = [...frames.entries()].find(([, frame]) => frame.contentWindow === event.source)?.[0]
  if (drawable.handle(id, event)) return
  if (!id) return
  if (apiBridge.handle(id, event.source, data)) return
  if (routerBridge.handle(id, event.source, data)) return
  if (authBridge.handle(id, event.source, data)) return
  if (storageBridge.handle(id, event.source, data)) return
  if (permissionBridge.handle(id, event.source, data)) return
  if (data.kind === 'ready') {
    if (!ready.value.has(id)) ready.value = new Set([...ready.value, id])
    const item = props.items.find((entry) => entry.id === id)
    if (item) { push(item); configureSource(id) }
    return
  }
  if (data.kind === 'resize' && !props.editing) {
    const width = Number(data.width)
    const height = Number(data.height)
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    reportSize(id, width, height)
    return
  }
  if (data.kind === 'pointer') {
    // 设计态不转发：那时光标要留给 Leafer 做选择/拖拽（`pointerEvents: none` 只挡父层，
    // 挡不住已经从 iframe 内部冒上来的这一条）。
    if (props.editing) return
    const local = data.local
    if (!local || !Number.isFinite(local.x) || !Number.isFinite(local.y)) return
    // 坐标是相对 iframe 文档的：整页模式的 iframe 按设计视口开、再由外层缩放，
    // 所以要换算回图元盒子的局部像素，否则命中区会整体偏移并放大（1440/128 倍）。
    const frame = props.items.find((entry) => entry.id === id)?.frame
    const x = frame ? frame.x + Number(local.x) * frame.scale : Number(local.x)
    const y = frame ? frame.y + Number(local.y) * frame.scale : Number(local.y)
    emit('pointer', { id, type: String(data.type ?? ''), local: { x, y } })
    return
  }
  if (data.kind === 'request' && !props.editing) {
    const kind = String(data.requestKind ?? '')
    if (!KNOWN_REQUESTS.has(kind)) {
      console.warn(
        `[canvas] HTML 图元「${id}」发起了未知数据请求「${kind}」；` +
          `可用请求：${[...KNOWN_REQUESTS].join(' / ')}`
      )
      return
    }
    const params = data.params && typeof data.params === 'object' && !Array.isArray(data.params)
      ? (data.params as Record<string, unknown>)
      : {}
    emit('request', { nodeId: id, kind: kind as NodeDataRequest['kind'], params })
    return
  }
  if (data.kind === 'event' && !props.editing) {
    // 脚本上报的类型必须是画布认识的十种之一，否则事件绑定表里根本没有对应动作可执行。
    // 悄悄透传会让作者以为绑好了却没反应，所以不认识就丢弃并给出可执行的提示。
    const type = String(data.type ?? '')
    if (!KNOWN_EVENTS.has(type)) {
      console.warn(
        `[canvas] HTML 图元「${id}」上报了未知事件「${type}」；` +
          `可用事件：${CANVAS_EVENT_TYPES.join(' / ')}`
      )
      return
    }
    // 源码组件 `emit(name, ...args)` 的回传走同一条通道：`event` 是组件声明的事件名，
    // `args` 是原始参数。绑定表里按名字匹配，动作仍走同一条 CAPABILITY/ACTION 通道。
    const detail = data.detail
    const value = type === 'COMPONENT_EVENT' && detail && typeof detail === 'object' && Array.isArray(detail.args)
      ? { event: String(detail.event ?? ''), args: detail.args as unknown[] }
      : (data.detail ?? undefined)
    emit('event', {
      type: type as CanvasEventType,
      nodeId: id,
      value
    })
  }
}

window.addEventListener('message', onMessage)
onBeforeUnmount(() => {
  apiBridge.cancelNode(undefined, '图元已卸载')
  routerBridge.cancelNode(undefined, '图元已卸载')
  authBridge.cancelNode(undefined, '图元已卸载')
  storageBridge.cancelNode(undefined, '图元已卸载')
  window.removeEventListener('message', onMessage)
  frames.clear()
  canvases.clear()
  drawable.clear()
})

/**
 * 文档换了（改源码 / 换主题）等于换了一个浏览上下文，就绪状态要跟着重置。
 *
 * 注意不能挂在 `@load` 上：`srcdoc` 首次载入也会触发 `load`，而 iframe 里的脚本
 * 在解析阶段就发出了 `ready`，两者是竞态的。实测顺序是「ready 到 → push 成功 →
 * load 到」，在 `load` 里重置会把刚拿到的就绪状态抹掉，表现为首帧有值、之后
 * 数据变化再也不更新。所以只在文档字符串**真的变了**时重置。
 */
const lastDocuments = new Map<string, string>()

watch(
  () => props.items.map((item) => [item.id, item.document] as const),
  (entries) => {
    const retained = new Set(entries.map(([id]) => id))
    for (const id of lastDocuments.keys()) {
      if (retained.has(id)) continue
      reportedSize.delete(id)
      apiBridge.cancelNode(id, '图元已卸载')
      routerBridge.cancelNode(id, '图元已卸载')
      authBridge.cancelNode(id, '图元已卸载')
      storageBridge.cancelNode(id, '图元已卸载')
      lastDocuments.delete(id)
      drawable.remove(id)
      delete renderers.value[id]
      ready.value = new Set([...ready.value].filter((entry) => entry !== id))
    }
    for (const [id, document] of entries) {
      if (lastDocuments.get(id) === document) continue
      reportedSize.delete(id)
      apiBridge.cancelNode(id, '图元文档已改变')
      routerBridge.cancelNode(id, '图元文档已改变')
      authBridge.cancelNode(id, '图元文档已改变')
      storageBridge.cancelNode(id, '图元文档已改变')
      lastDocuments.set(id, document)
      drawable.remove(id)
      ready.value = new Set([...ready.value].filter((entry) => entry !== id))
    }
  },
  { deep: true, immediate: true }
)

defineExpose({ confirmSourceRoute })
</script>

<template>
  <div
    class="html-live-layer"
    :style="{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})` }"
  >
    <div
      v-for="item in items"
      :key="`${contextEpoch}:${item.id}`"
      class="html-live-node"
      :data-html-live-node="item.id"
      :data-source-renderer="renderers[item.id] === 'native' ? 'source-native' : 'dom'"
      :data-source-reason="renderers[item.id] || 'pending'"
      :style="{
        width: sizeOf(item).width + 'px',
        height: sizeOf(item).height + 'px',
        transform: `translate(${item.x}px, ${item.y}px) rotate(${item.rotation}deg) scale(${item.scaleX ?? item.scale}, ${item.scaleY ?? item.scale})`,
        // 设计态把指针让给画布：否则点图元只是点进 iframe，选不中也拖不动。
        pointerEvents: editing ? 'none' : 'auto'
      }"
    >
      <div
        class="html-live-frame-box"
        :style="{
          width: item.frame.width + 'px',
          height: item.frame.height + 'px',
          transform: `translate(${item.frame.x}px, ${item.frame.y}px) scale(${item.frame.scale})`
        }"
      >
        <canvas
          :ref="element => { if (element) canvases.set(item.id, element as HTMLCanvasElement); else canvases.delete(item.id) }"
          class="html-live-native"
          :style="{ visibility: renderers[item.id] === 'native' ? 'visible' : 'hidden' }"
          aria-hidden="true"
        />
        <iframe
          :ref="(element) => bind(element as HTMLIFrameElement | null, item.id)"
          class="html-live-frame"
          :srcdoc="item.document"
          :title="`图元 ${item.id}`"
          :style="{ opacity: renderers[item.id] === 'native' ? 0 : 1 }"
          @load="push(item); configureSource(item.id)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.html-live-layer {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
  pointer-events: none;
}
.html-live-node {
  position: absolute;
  transform-origin: 0 0;
}
.html-live-frame-box {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: 0 0;
  overflow: hidden;
}
.html-live-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
}
.html-live-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
