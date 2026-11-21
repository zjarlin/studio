import { ref, type Ref } from 'vue'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_VIEWPORT, type HostViewportPort } from '../../shared/viewport.ts'

/**
 * 宿主视口端口。
 *
 * 页面包不能读应用壳的 `useAppStore().getMobile`（会把壳的 pinia 拖进 studio），
 * 但详情/描述列表需要按移动端切换排版。宿主把「移动端」的响应式引用绑定到
 * `HOST_VIEWPORT`；未注入时固定为桌面端，独立预览与测试按桌面布局渲染。
 */
export type { HostViewportPort } from '../../shared/viewport.ts'

const fallbackMobile = ref(false)

const fallback: HostViewportPort = { mobile: fallbackMobile }

const current = (): HostViewportPort => resolveService(HOST_VIEWPORT) ?? fallback

/** 当前是否移动端（宿主响应式引用）。 */
export let mobile: Ref<boolean> = current().mobile

onResolverChange(() => {
  mobile = current().mobile
})
