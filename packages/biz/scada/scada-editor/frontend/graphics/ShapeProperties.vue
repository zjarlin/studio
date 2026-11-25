<script setup lang="ts">
import type { DrawingPoint, DrawingShape } from '@scada-kernel/graphics/scene.mjs';
import type { GeometryKey } from './types.ts';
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
    event: Event
) {
    emit('update', { [key]: Number((event.target as HTMLInputElement).value) })
}
function points(event: Event) {
    const value = (event.target as HTMLTextAreaElement).value.trim()
    const parsed = value.split(/\s+/).map((pair) => {
        const [x, y] = pair.split(',').map(Number)
        return { x, y }
    })
    emit('update', { points: parsed })
}
</script>

<template>
    <p>{{ t('shapes.' + shape.kind) }}</p>
    <template v-for="key in geometry.filter((key) =>
        section === 'appearance'
            ? key === 'strokeWidth'
            : section === 'geometry'
                ? key !== 'strokeWidth'
                : true
    )" :key="key">
        <label v-if="shape.kind !== 'text' || !['width', 'height', 'strokeWidth'].includes(key)">
            {{ t('shapes.' + key) }}
            <span class="geometry-control">
                <input type="number" step="any" :aria-label="t('shapes.' + key)"
                    :value="formatGeometry(key, shape[key])" :disabled="!editing" @change="number(key, $event)" />
                <span v-if="geometryUnit(key)" class="geometry-unit" aria-hidden="true">{{
                    geometryUnit(key)
                    }}</span>
            </span>
        </label>
    </template>
    <template v-if="section !== 'geometry'">
        <label v-for="key in ['fill', 'stroke'] as const" :key="key">
            {{ t('shapes.' + key) }}
            <input :value="shape[key]" :disabled="!editing" placeholder="#38bdf8 / none"
                @change="emit('update', { [key]: ($event.target as HTMLInputElement).value })" />
        </label>
        <template v-if="shape.kind === 'sector'">
            <label v-for="key in ['startAngle', 'endAngle'] as const" :key="key">
                {{ t('shapes.' + key) }}
                <span class="geometry-control">
                    <input type="number" min="-360" max="360" :aria-label="t('shapes.' + key)" :value="shape[key]"
                        :disabled="!editing" @change="number(key, $event)" />
                    <span class="geometry-unit" aria-hidden="true">°</span>
                </span>
            </label>
        </template>
        <label v-if="complexPoints.includes(shape.kind)">
            {{ t('shapes.points') }}
            <textarea :value="pointsText(shape.points)" :disabled="!editing" rows="4" @change="points" />
        </label>
        <template v-if="shape.kind === 'text'">
            <label>{{ t('shapes.text') }}
                <input :value="shape.text" :disabled="!editing" maxlength="2000"
                    @change="emit('update', { text: ($event.target as HTMLInputElement).value })" />
            </label>
            <label>{{ t('shapes.fontSize') }}
                <span class="geometry-control">
                    <input type="number" min="8" max="256" :aria-label="t('shapes.fontSize')" :value="shape.fontSize"
                        :disabled="!editing" @change="number('fontSize', $event)" />
                    <span class="geometry-unit" aria-hidden="true">px</span>
                </span>
            </label>
        </template>
    </template>
</template>
