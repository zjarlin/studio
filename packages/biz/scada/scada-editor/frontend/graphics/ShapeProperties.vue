<script setup lang="ts">
import type { DrawingPoint, DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import PanelInput from './PanelInput.vue'
import type { GeometryKey } from './types.ts'

// 几何 / 外观字段。控件统一用 Element Plus（经 PanelInput 包一层草稿态），
// 与属性面板其它页签保持同一套外观；单位后缀仍用绝对定位叠在输入框右侧。
defineProps<{
    shape: DrawingShape
    section?: 'appearance' | 'geometry'
    editing: boolean
    t: (key: string) => string
}>()
const emit = defineEmits<{
    update: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
}>()
// 几何字段清单：类型与清单同源于 `types.ts`，不在组件里另立一份枚举。
const geometry: GeometryKey[] = ['x', 'y', 'width', 'height', 'scale', 'rotation', 'strokeWidth']
const geometryUnits: Partial<Record<GeometryKey, string>> = {
    x: 'px',
    y: 'px',
    width: 'px',
    height: 'px',
    strokeWidth: 'px',
    scale: '×',
    rotation: '°'
}
// 位置和尺寸统一保留两位小数，避免同一组属性出现 536.11 与 160 混排。
const preciseGeometry = new Set<GeometryKey>(['x', 'y', 'width', 'height'])
function formatGeometry(key: GeometryKey, value: number) {
    return preciseGeometry.has(key) ? Number(value).toFixed(2) : value
}
function geometryUnit(key: GeometryKey) {
    return geometryUnits[key] ?? ''
}
const complexPoints = ['polygon', 'polyline', 'bezier']
const pointsText = (points: DrawingPoint[] = []) =>
    points.map((point) => `${point.x},${point.y}`).join(' ')
function number(
    key: (typeof geometry)[number] | 'fontSize' | 'startAngle' | 'endAngle',
    value: string
) {
    emit('update', { [key]: Number(value) })
}
function points(value: string) {
    const parsed = value
        .trim()
        .split(/\s+/)
        .map((pair) => {
            const [x, y] = pair.split(',').map(Number)
            return { x, y }
        })
    emit('update', { points: parsed })
}
</script>

<template>
    <p>{{ t('shapes.' + shape.kind) }}</p>
    <template
        v-for="key in geometry.filter((key) =>
            section === 'appearance'
                ? key === 'strokeWidth'
                : section === 'geometry'
                  ? key !== 'strokeWidth'
                  : true
        )"
        :key="key"
    >
        <label v-if="shape.kind !== 'text' || !['width', 'height', 'strokeWidth'].includes(key)">
            {{ t('shapes.' + key) }}
            <span class="geometry-control">
                <PanelInput type="number" step="any" :aria-label="t('shapes.' + key)"
                    :model-value="String(formatGeometry(key, shape[key]))" :disabled="!editing"
                    @change="(value: string) => number(key, value)" />
                <span v-if="geometryUnit(key)" class="geometry-unit" aria-hidden="true">{{
                    geometryUnit(key)
                    }}</span>
            </span>
        </label>
    </template>
    <template v-if="section !== 'geometry'">
        <label v-for="key in ['fill', 'stroke'] as const" :key="key">
            {{ t('shapes.' + key) }}
            <PanelInput :model-value="shape[key]" :disabled="!editing" placeholder="#38bdf8 / none"
                @change="(value: string) => emit('update', { [key]: value })" />
        </label>
        <template v-if="shape.kind === 'sector'">
            <label v-for="key in ['startAngle', 'endAngle'] as const" :key="key">
                {{ t('shapes.' + key) }}
                <span class="geometry-control">
                    <PanelInput type="number" min="-360" max="360" :aria-label="t('shapes.' + key)"
                        :model-value="String(shape[key])" :disabled="!editing"
                        @change="(value: string) => number(key, value)" />
                    <span class="geometry-unit" aria-hidden="true">°</span>
                </span>
            </label>
        </template>
        <label v-if="complexPoints.includes(shape.kind)">
            {{ t('shapes.points') }}
            <PanelInput type="textarea" :rows="4" :model-value="pointsText(shape.points)" :disabled="!editing"
                @change="points" />
        </label>
        <template v-if="shape.kind === 'text'">
            <label>{{ t('shapes.text') }}
                <PanelInput :model-value="shape.text" :disabled="!editing" :maxlength="2000"
                    @change="(value: string) => emit('update', { text: value })" />
            </label>
            <label>{{ t('shapes.fontSize') }}
                <span class="geometry-control">
                    <PanelInput type="number" min="8" max="256" :aria-label="t('shapes.fontSize')"
                        :model-value="String(shape.fontSize)" :disabled="!editing"
                        @change="(value: string) => number('fontSize', value)" />
                    <span class="geometry-unit" aria-hidden="true">px</span>
                </span>
            </label>
        </template>
    </template>
</template>

<style scoped>
/* 单位后缀叠在输入框右侧：输入框里的数字要留出让位，否则「536.11px」会压住单位。
   这段原先写在宿主的 workbench.css 里（只对 .object-properties 生效），
   面板独立挂载（独立预览、夹具）时单位就盖在数字上了，因此跟着组件走。 */
.geometry-control {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
}

.geometry-control :deep(.el-input__inner) {
    padding-right: 26px;
}

.geometry-unit {
    position: absolute;
    right: 8px;
    color: var(--scada-text-faint);
    font-size: 10px;
    pointer-events: none;
}
</style>
