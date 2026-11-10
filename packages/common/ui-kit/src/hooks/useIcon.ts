/**
 * 以渲染函数方式取图标 VNode（表格列、动态菜单等需要传 VNode 的地方用）。
 * 图标组件本身已是 ui-kit 的唯一实现，这里只做一个薄封装。
 */
import { h } from 'vue'
import type { VNode } from 'vue'
import { Icon } from '../components/Icon'

export interface IconProps {
  icon: string
  size?: number
  color?: string
}

export const useIcon = (props: IconProps): VNode => h(Icon, props)
