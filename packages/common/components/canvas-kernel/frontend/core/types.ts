/**
 * 画布内核的对外形状：事件载荷、底座句柄、组件层节点。
 *
 * 这三个类型原先写在 `.vue` 的 `<script setup>` 里，消费者只能靠
 * `InstanceType<typeof CanvasSurface>` 反推句柄、靠结构复制节点字段。
 * 它们是内核的公开 API（不含业务语义），所以放在内核自己的切片里，
 * 与 `plugin/types.d.mts` 同级——页面与画布底座都不再各自镜像一份。
 */
import type { Component } from 'vue'
import type { Group } from 'leafer-ui'
import type { CanvasEventType } from '../events/event-map.mjs'
import type { SymbolNodeView } from '../plugin/types.d.mts'

/** 运行态图元事件：`type` 只取事件映射表里的值，业务语义由宿主解释。 */
export interface CanvasEventPayload {
  type: CanvasEventType
  nodeId: string
  pointer?: { x: number; y: number }
  value?: unknown
}

/** 画布底座对上层公开的接口（`fit` / `zoom` / 对象表 / 事件派发）。 */
export interface CanvasFocusBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface CanvasFocusOptions {
  gap?: number
  maxScale?: number
  /** 保持当前缩放，只平移把对象带到视口中央（整页适应视图下聚光用）。 */
  keepScale?: boolean
  /** `keepScale` 时的目标缩放；缺省取当前视口缩放。 */
  scale?: number
}

export interface CanvasSurfaceHandle {
  fit(): void
  /** 按 cover 等比铺满当前视口；超出的部分可通过平移查看。 */
  fill(): void
  focus(bounds: CanvasFocusBounds, options?: CanvasFocusOptions): void
  zoom(factor: number): void
  point(clientX: number, clientY: number): { x: number; y: number }
  /** 承载画布的 DOM 节点，用于按视口尺寸判断可见范围。 */
  surface?: HTMLElement
  world(): Group | undefined
  render(renderer: (world: Group, objects: Map<string, Group>) => void): void
  dispatch(type: CanvasEventType, nodeId: string, value?: unknown): void
  select(ids: string | readonly string[]): void
  objects: Map<string, Group>
  getObject(id: string): Group | undefined
}

/** `ComponentLayer` 的输入节点：位置/尺寸/旋转 + 宿主注入的页面数据。 */
export interface ComponentNode {
  node: SymbolNodeView
  component: Component
  x: number
  y: number
  scale: number
  /** 容器布局按轴拉伸时的独立缩放；省略时继承 scale。 */
  scaleX?: number
  scaleY?: number
  rotation: number
  width: number
  height: number
  /** 宿主注入的页面数据；设计态同样可读，便于所见即所得。 */
  data?: Record<string, unknown>
  /** 由宿主按图元 props 契约与运行绑定解析出的组件参数。 */
  props?: Record<string, unknown>
  /** 鼠标事件是否交给组件：设计态为 false，组件内部仍可渲染只读预览。 */
  interactive?: boolean
}
