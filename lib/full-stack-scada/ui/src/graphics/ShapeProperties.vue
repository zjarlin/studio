<script setup lang="ts">
import type { DrawingPoint, DrawingShape } from './scene.mjs'
defineProps<{
  shape: DrawingShape
  editing: boolean
  t: (key: string) => string
}>()
const emit = defineEmits<{
  update: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
}>()
const geometry = ['x', 'y', 'width', 'height', 'scale', 'rotation', 'strokeWidth'] as const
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
  <template v-for="key in geometry" :key="key">
    <label v-if="shape.kind !== 'text' || !['width', 'height', 'strokeWidth'].includes(key)">
      {{ t('shapes.' + key) }}
      <input
        type="number"
        step="any"
        :value="shape[key]"
        :disabled="!editing"
        @change="number(key, $event)"
      />
    </label>
  </template>
  <label v-for="key in ['fill', 'stroke'] as const" :key="key">
    {{ t('shapes.' + key) }}
    <input
      :value="shape[key]"
      :disabled="!editing"
      placeholder="#38bdf8 / none"
      @change="emit('update', { [key]: ($event.target as HTMLInputElement).value })"
    />
  </label>
  <template v-if="shape.kind === 'sector'">
    <label v-for="key in ['startAngle', 'endAngle'] as const" :key="key">
      {{ t('shapes.' + key) }}
      <input
        type="number"
        min="-360"
        max="360"
        :value="shape[key]"
        :disabled="!editing"
        @change="number(key, $event)"
      />
    </label>
  </template>
  <label v-if="complexPoints.includes(shape.kind)">
    {{ t('shapes.points') }}
    <textarea :value="pointsText(shape.points)" :disabled="!editing" rows="4" @change="points" />
  </label>
  <template v-if="shape.kind === 'text'">
    <label
      >{{ t('shapes.text') }}
      <input
        :value="shape.text"
        :disabled="!editing"
        maxlength="2000"
        @change="emit('update', { text: ($event.target as HTMLInputElement).value })"
      />
    </label>
    <label
      >{{ t('shapes.fontSize') }}
      <input
        type="number"
        min="8"
        max="256"
        :value="shape.fontSize"
        :disabled="!editing"
        @change="number('fontSize', $event)"
      />
    </label>
  </template>
</template>
