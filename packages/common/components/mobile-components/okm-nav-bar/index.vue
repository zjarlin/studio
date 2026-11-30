<script setup lang="ts">
import { computed, resolveComponent } from 'vue'
import { useRouter } from 'vue-router'

/**
 * 移动端通用导航栏：左侧返回，中间标题。
 *
 * 标题只通过 `title` prop 设置。返回行为二选一：
 * - 传 `onClickBack`（例如带参跳转到指定页）——完全交给宿主；
 * - 不传——组件内默认 `router.back()`。
 *
 * vant 由宿主全局注册（`VantCompiletimePlugin` → `createVuePlugin(id, Vant)`），
 * 包内不 `import 'vant'`；用 `resolveComponent` 探测是否可用——未装的宿主
 * 渲染空导航栏、不抛错（与 `MobileLayout` 的 `van-tabbar` 探测同一模式）。
 */
const props = defineProps<{
    /** 导航栏中间的标题文案。 */
    title: string
    /** 隐藏左侧返回箭头（例如首页/根页面）。 */
    hideBack?: boolean
    /** 自定义返回行为；不传时默认 `router.back()`。 */
    onClickBack?: () => void
}>()

const router = useRouter()

const VanNavBar = resolveComponent('van-nav-bar')
const hasVantNavBar = computed(() => typeof VanNavBar !== 'string')

function onBack() {
    if (props.onClickBack) props.onClickBack()
    else void router.back()
}
</script>

<template>
    <component
        :is="VanNavBar"
        v-if="hasVantNavBar"
        :title="title"
        left-arrow
        :left-text="hideBack ? undefined : '返回'"
        fixed
        placeholder
        safe-area-inset-top
        @click-left="onBack"
    />
</template>
