<script setup lang="ts">
withDefaults(
  defineProps<{
    expandLabel: string
    summary?: string
    showExpand?: boolean
    expandGlyph?: string
    actionLabel?: string
    actionGlyph?: string
    actionClass?: string
    actionDisabled?: boolean
    /** 横向工具条里的收起态：按钮与摘要排成一行，不再竖排。 */
    horizontal?: boolean
  }>(),
  {
    summary: '',
    showExpand: true,
    expandGlyph: '»',
    actionLabel: '',
    actionGlyph: '',
    actionClass: '',
    actionDisabled: false,
    horizontal: false
  }
)

defineEmits<{
  expand: []
  action: []
}>()
</script>

<template>
  <div class="panel-rail" :class="{ 'is-horizontal': horizontal }">
    <button
      v-if="showExpand"
      type="button"
      :aria-label="expandLabel"
      :title="expandLabel"
      @click="$emit('expand')"
    >
      {{ expandGlyph }}
    </button>
    <span v-if="summary">{{ summary }}</span>
    <button
      v-if="actionLabel"
      type="button"
      :class="actionClass"
      :aria-label="actionLabel"
      :title="actionLabel"
      :disabled="actionDisabled"
      @click="$emit('action')"
    >
      {{ actionGlyph }}
    </button>
  </div>
</template>

<style scoped>
.panel-rail,
.panel-rail * {
  box-sizing: border-box;
}
.panel-rail button {
  border: 1px solid var(--scada-edge-soft);
  border-radius: 5px;
  background: var(--scada-button-bg);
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
.panel-rail button:hover:not(:disabled) {
  background: var(--scada-button-hover);
  border-color: var(--scada-accent-border-strong);
  color: var(--scada-text);
}
.panel-rail button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.panel-rail button:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
.panel-rail.properties-rail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  align-items: center;
  margin-top: 4px;
}
.panel-rail.palette-rail button {
  width: 28px;
  padding: 4px 0;
  font-size: 14px;
}
.panel-rail.palette-rail span {
  max-height: 100%;
  overflow: hidden;
  writing-mode: vertical-rl;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.panel-rail.palette-rail.is-horizontal {
  flex-direction: row;
  align-items: center;
  gap: 8px;
  width: auto;
}
.panel-rail.palette-rail.is-horizontal span {
  writing-mode: horizontal-tb;
}
.panel-rail.properties-rail .rail-action {
  width: 30px;
  padding: 5px 0;
  text-align: center;
  font-size: 14px;
}
@media (max-width: 850px) {
  .panel-rail.properties-rail {
    flex-direction: row;
    margin: 0;
  }
}
</style>
