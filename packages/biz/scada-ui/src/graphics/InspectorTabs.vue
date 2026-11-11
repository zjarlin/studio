<script setup lang="ts">
import { toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { INSPECTOR_TABS, type InspectorTab } from './inspector-tabs.mjs'
import { graphicsMessages } from './messages'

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
    <button
      v-for="name in INSPECTOR_TABS"
      :key="name"
      type="button"
      role="tab"
      :aria-selected="current === name"
      :class="{ active: current === name }"
      @click="emit('select', name)"
    >
      {{ t('tabs.' + name) }}
    </button>
  </nav>
</template>

<style scoped>
/* 页签固定在面板顶部，内容在其下方滚动：属性再多也不会把页签挤到看不见的位置。
   五个页签必须同屏可见：默认按文案自然宽度，面板窄到 216px 时才等比收缩。 */
.inspector-tabs {
  display: flex;
  gap: 2px;
  overflow-x: auto;
  border-bottom: 1px solid var(--scada-track);
  scrollbar-width: thin;
}
/* 选择器叠两个类：右栏对 :deep(button) 统一补了窄内边距与字号（.object-properties button），
   只用单个类的优先级打不过它，页签会被压成「常…」「装…」，五个页签就只剩省略号可读了。 */
.inspector-tabs.inspector-tabs-scope button {
  flex: 1 1 auto;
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
