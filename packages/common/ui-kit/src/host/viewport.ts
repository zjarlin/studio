import { ref, type Ref } from 'vue'

/**
 * 宿主视口端口。
 *
 * 页面包不能读应用壳的 `useAppStore().getMobile`（会把壳的 pinia 拖进 studio），
 * 但详情/描述列表需要按移动端切换排版。宿主在启动时把「移动端」的响应式引用
 * 注入这里；未注入时固定为桌面端，独立预览与测试按桌面布局渲染。
 */
export interface HostViewportPort {
  mobile: Ref<boolean>
}

const fallbackMobile = ref(false)

let port: HostViewportPort = { mobile: fallbackMobile }

export function configureHostViewport(next: Partial<HostViewportPort>): void {
  port = { ...port, ...next }
  mobile = port.mobile
}

/** 当前是否移动端（宿主响应式引用）。 */
export let mobile: Ref<boolean> = fallbackMobile
