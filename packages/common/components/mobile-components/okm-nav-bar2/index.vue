<script setup lang="ts">
import { useRouter } from 'vue-router'

/**
 * 移动端通用导航栏：左侧返回，中间标题。
 *
 * 标题只通过 `title` prop 设置。返回行为二选一：
 * - 传 `onClickBack`（例如带参跳转到指定页）——完全交给宿主；
 * - 不传——组件内默认 `router.back()`。
 *
 * `van-nav-bar` 由宿主全局注册（`VantCompiletimePlugin`），包内不 `import 'vant'`。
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

function onBack() {
    if (props.onClickBack) props.onClickBack()
    else void router.back()
}
</script>

<template>
    <van-nav-bar
        :title="title"
        fixed
        placeholder
        safe-area-inset-top
    />
</template>

<style scoped>
:deep(.van-nav-bar) {
    --van-nav-bar-background: #4d7ff0;
    --van-nav-bar-title-text-color: #fff;
    --van-nav-bar-text-color: #fff;
    --van-nav-bar-icon-color: #fff;
}
</style>
