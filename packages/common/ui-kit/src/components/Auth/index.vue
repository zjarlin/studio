<script setup lang="ts">
// 权限门：不满足时**不创建**默认插槽里的内容。
//
// 插槽在父组件里是「函数」而不是「已创建的 vnode」，子组件不渲染 `<slot>` 就不会
// 调用它，子组件也就不会 setup / mounted，自然不会有 onMounted 里的接口请求。
// 这正是运行期指令（display:none）做不到的：指令钩子跑的时候子组件早已挂载。
//
// 用法：
//   <Auth permi="system:user:create"><el-button>新增</el-button></Auth>
//   <Auth :permi="['a', 'b']">任一命中即显示</Auth>
//   <Auth role="super_admin">...</Auth>
//   <Auth permi="x"><template #fallback>无权限</template></Auth>
import { computed } from 'vue'
import { checkPermi, checkRole } from '@ui-kit/host'

const props = defineProps<{
  /** 需要的权限，任一命中即可；与 `role` 同时出现时两者都要满足。 */
  permi?: string | string[]
  /** 需要的角色，任一命中即可（超管始终放行）；与 `permi` 同时出现时两者都要满足。 */
  role?: string | string[]
}>()

const toList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

const allowed = computed(() => {
  const permi = toList(props.permi)
  const role = toList(props.role)
  if (permi.length === 0 && role.length === 0) {
    return true
  }
  // 读的是宿主注入的响应式会话（shallowRef），权限刷新后这里会重新求值。
  return (permi.length === 0 || checkPermi(permi)) && (role.length === 0 || checkRole(role))
})
</script>

<template>
  <slot v-if="allowed" />
  <slot v-else name="fallback" />
</template>
