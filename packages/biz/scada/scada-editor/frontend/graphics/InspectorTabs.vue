<script setup lang="ts">
import { INSPECTOR_TABS, type InspectorTab } from '@scada-kernel/graphics/inspector-tabs.mjs';
import { toRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { graphicsMessages } from './messages';

// 属性面板的页签导航：只负责「列出页签、标出当前项、点击上报」。
// 页签集合来自 inspector-tabs.mjs，面板只消费 tab 值，避免两边各写一份列表。
const props = defineProps<{ tab: InspectorTab }>()
const emit = defineEmits<{ select: [tab: InspectorTab] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
// props 解构会丢响应性，用 toRef 保持模板里跟随外部切换。
const current = toRef(props, 'tab')
</script>

<template>
    <nav class="inspector-tabs inspector-tabs-scope" role="tablist" :aria-label="t('properties')">
        <button v-for="name in INSPECTOR_TABS" :key="name" type="button" role="tab" :aria-selected="current === name"
            :class="{ active: current === name }" @click="emit('select', name)">
            {{ t('tabs.' + name) }}
        </button>
    </nav>
</template>

<style scoped>
/* 页签按内容换行，窄屏也保留完整入口。 */
.inspector-tabs {
    display: flex;
    gap: 2px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--scada-track);
    scrollbar-width: thin;
}

.inspector-tabs.inspector-tabs-scope button {
    flex: 0 0 auto;
    min-width: 0;
    height: auto;
    padding: 6px 4px;
    border: 1px solid transparent;
    border-bottom: none;
    border-radius: 5px 5px 0 0;
    background: transparent;
    color: var(--scada-text-muted);
    font: inherit;
    font-size: 12px;
    line-height: 1.2;
    white-space: nowrap;
    text-align: center;
}

.inspector-tabs.inspector-tabs-scope button.active {
    border-color: var(--scada-track);
    background: var(--scada-bg-panel);
    color: var(--scada-text-accent);
}
</style>
