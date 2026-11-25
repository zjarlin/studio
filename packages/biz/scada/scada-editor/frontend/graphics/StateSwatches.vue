<script setup lang="ts">
import { stateSwatches } from '@scada-kernel/graphics/state-swatches.mjs'
import type { SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'
import { useCanvasTheme } from './useCanvasTheme'

// 状态色块的唯一实现：工具条与属性面板「颜色」页共用，避免两处各写一份色表。
// 颜色直接取自画布调色板，切主题后色块与图元同时变化。
defineProps<{ state?: SymbolState; disabled?: boolean }>()
const emit = defineEmits<{ pick: [state: SymbolState] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
const theme = useCanvasTheme()
// 主题变化才重新取色，不随每次渲染生成新数组。
const swatches = computed(() => stateSwatches(theme.value))
</script>

<template>
    <span class="state-swatches" role="group" :aria-label="t('state')">
        <button v-for="swatch in swatches" :key="swatch.state" type="button" class="state-swatch"
            :class="{ active: state === swatch.state }" :style="{ background: swatch.color }"
            :aria-pressed="state === swatch.state" :disabled="disabled" :title="t('states.' + swatch.state)"
            :aria-label="t('states.' + swatch.state)" @click="emit('pick', swatch.state)" />
    </span>
</template>

<style scoped>
.state-swatches {
    display: flex;
    flex: 0 0 auto;
    gap: 3px;
}

/* 圆点而不是带文字的按钮：一排 4 个状态不占宽度。 */
.state-swatch {
    flex: 0 0 auto;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1px solid var(--scada-edge);
    border-radius: 50%;
    background: var(--scada-bg-chip);
    cursor: pointer;
}

.state-swatch.active {
    border-color: var(--scada-accent-strong, var(--scada-accent));
    box-shadow: 0 0 0 2px var(--scada-accent-border);
}

.state-swatch:disabled {
    opacity: 0.38;
    cursor: not-allowed;
}
</style>
