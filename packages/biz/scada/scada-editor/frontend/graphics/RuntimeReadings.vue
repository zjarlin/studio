<script setup lang="ts">
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs';
import type { DrawingNode } from '@scada-kernel/graphics/scene.mjs';
import { useI18n } from 'vue-i18n';
import { graphicsMessages } from './messages';

defineProps<{
    points: DrawingNode[]
    readings?: Record<string, DrawingReading>
    highlightNode?: string
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
</script>

<template>
    <div class="runtime-readings" role="status" :aria-label="t('livePoints')">
        <span v-for="node in points" :key="node.id" :data-point-node="node.id"
            :data-quality="readings?.[node.id]?.status ?? 'missing'"
            :data-highlight="highlightNode === node.id ? 'true' : undefined">
            <b>{{ node.label || node.id }}</b> ·
            {{
                readings?.[node.id]?.status === 'good'
                    ? readings?.[node.id]?.text
                    : t('runtime.' + (readings?.[node.id]?.status ?? 'missing'))
            }}
            <i v-if="typeof readings?.[node.id]?.fillFraction === 'number'" class="runtime-range"
                :data-fill="readings?.[node.id]?.fillFraction">
                {{ readings?.[node.id]?.rangeMin }}~{{ readings?.[node.id]?.rangeMax }}
            </i>
        </span>
    </div>
</template>

<style scoped>
.runtime-readings {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    padding: 10px 16px;
    max-height: 120px;
    overflow: auto;
    font-size: 12px;
    border-top: 1px solid var(--edge);
    flex-shrink: 0;
}

.runtime-readings [data-quality='good'] {
    color: var(--scada-ok);
}

.runtime-readings [data-quality='bad'],
.runtime-readings [data-quality='stale'] {
    color: var(--scada-warn);
}

.runtime-range {
    margin-left: 6px;
    color: var(--el-text-color-secondary, #909399);
    font-style: normal;
}

.runtime-readings span[data-highlight='true'] {
    outline: 2px solid var(--scada-highlight);
    outline-offset: 2px;
    border-radius: 4px;
}
</style>
