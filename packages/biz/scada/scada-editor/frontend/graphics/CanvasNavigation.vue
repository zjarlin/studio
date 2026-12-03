<script setup lang="ts">
import { ElButton } from 'element-plus'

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
    <ElButton text size="small" :aria-label="zoomOutLabel" :title="zoomOutLabel" @click="$emit('zoomOut')">−</ElButton>
    <ElButton text size="small" :aria-label="zoomInLabel" :title="zoomInLabel" @click="$emit('zoomIn')">＋</ElButton>
    <ElButton v-if="showFit" text size="small" :aria-label="fitLabel" :title="fitLabel" @click="$emit('fit')">⤢</ElButton>
  </div>
</template>

<style scoped>
.canvas-navigation,
.canvas-navigation * {
  box-sizing: border-box;
}
/* 画布右下角的浮动导航：位置与外框归这里，按钮本身是 el-button（text 形态），
 * 不再重复声明按钮皮肤 —— `.canvas-navigation button` 这类选择器会盖掉 `.el-button`。 */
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
.canvas-navigation > .el-button + .el-button {
  margin-left: 0;
}
.canvas-navigation > .el-button {
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
}
</style>
