<script setup lang="ts">
withDefaults(
  defineProps<{
    zoomOutLabel: string
    zoomInLabel: string
    fitLabel: string
    showFit?: boolean
  }>(),
  { showFit: false }
)

defineEmits<{
  zoomOut: []
  zoomIn: []
  fit: []
}>()
</script>

<template>
  <div class="canvas-navigation">
    <button type="button" :aria-label="zoomOutLabel" @click="$emit('zoomOut')">−</button>
    <button type="button" :aria-label="zoomInLabel" @click="$emit('zoomIn')">＋</button>
    <button v-if="showFit" type="button" :aria-label="fitLabel" @click="$emit('fit')">⤢</button>
  </div>
</template>

<style scoped>
.canvas-navigation,
.canvas-navigation * {
  box-sizing: border-box;
}
.canvas-navigation {
  display: flex;
  gap: 2px;
  position: absolute;
  bottom: 16px;
  right: 16px;
  padding: 3px;
  background: var(--scada-bg-float);
  border: 1px solid var(--scada-border);
  border-radius: 7px;
  box-shadow: 0 4px 20px var(--scada-shadow);
}
.canvas-navigation button {
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--scada-button-text);
  padding: 7px 10px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
  white-space: nowrap;
}
.canvas-navigation button:hover:not(:disabled) {
  background: var(--scada-button-hover);
  border-color: var(--scada-accent-border-strong);
  color: var(--scada-text);
}
.canvas-navigation button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.canvas-navigation button:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
</style>
