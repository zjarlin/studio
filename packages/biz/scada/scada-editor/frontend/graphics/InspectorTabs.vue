<script setup lang="ts">
import { INSPECTOR_TABS, type InspectorTab } from '@scada-kernel/graphics/inspector-tabs.mjs'
import { ElTabPane, ElTabs } from 'element-plus'
import { toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 属性面板的页签导航：只负责「列出页签、标出当前项、点击上报」。
// 页签集合来自 inspector-tabs.mjs，面板只消费 tab 值，避免两边各写一份列表。
//
// 用 el-tabs 而不是自己拼一串 role="tab" 按钮：页签是组件库已覆盖的基础控件
// （键盘左右切换、焦点环、选中态都由它给），自己实现等于重复造一遍。
// 内容区由 SelectionInspector 自己按 tab 渲染（一屏一个 body，共用一个滚动容器），
// 所以这里的 el-tab-pane 只承担「页签项」的语义，内容不渲染（`.el-tabs__content` 隐藏）。
const props = defineProps<{ tab: InspectorTab }>()
const emit = defineEmits<{ select: [tab: InspectorTab] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
// props 解构会丢响应性，用 toRef 保持模板里跟随外部切换。
const current = toRef(props, 'tab')

function change(name: string | number) {
    const next = String(name)
    if ((INSPECTOR_TABS as readonly string[]).includes(next)) emit('select', next as InspectorTab)
}
</script>

<template>
    <ElTabs class="inspector-tabs" :model-value="current" :aria-label="t('properties')" @tab-change="change">
        <ElTabPane v-for="name in INSPECTOR_TABS" :key="name" :name="name" :label="t('tabs.' + name)" />
    </ElTabs>
</template>

<style scoped>
/* 页签按内容换行，窄屏也保留完整入口；内容区隐藏，面板 body 由宿主渲染。 */
.inspector-tabs :deep(.el-tabs__header) {
    margin: 0 0 6px;
    border-bottom: 1px solid var(--scada-track);
}

.inspector-tabs :deep(.el-tabs__nav-wrap::after) {
    display: none;
}

.inspector-tabs :deep(.el-tabs__nav) {
    flex-wrap: wrap;
    row-gap: 2px;
}

.inspector-tabs :deep(.el-tabs__item) {
    height: 26px;
    padding: 0 4px;
    font-size: 12px;
    line-height: 26px;
    color: var(--scada-text-muted);
}

.inspector-tabs :deep(.el-tabs__item.is-active) {
    color: var(--scada-text-accent);
}

.inspector-tabs :deep(.el-tabs__active-bar) {
    background-color: var(--scada-accent);
}

.inspector-tabs :deep(.el-tabs__content) {
    display: none;
}
</style>
