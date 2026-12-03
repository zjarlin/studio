<script setup lang="ts">
import { ElButton } from 'element-plus'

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
    <ElButton
      v-if="showExpand"
      text
      size="small"
      :aria-label="expandLabel"
      :title="expandLabel"
      @click="$emit('expand')"
    >
      {{ expandGlyph }}
    </ElButton>
    <span v-if="summary">{{ summary }}</span>
    <ElButton
      v-if="actionLabel"
      text
      size="small"
      :class="actionClass"
      :aria-label="actionLabel"
      :title="actionLabel"
      :disabled="actionDisabled"
      @click="$emit('action')"
    >
      {{ actionGlyph }}
    </ElButton>
  </div>
</template>

<style scoped>
/* 折叠导轨：只做排布与竖排文字，按钮是 el-button（text 形态）。
 * 原来那段 `button { 背景/边框/内边距 }` 是「类 + 类型」选择器，优先级高于 `.el-button`，
 * 会把组件库皮肤整片盖回去 —— 面板里明明换了组件，看起来还是原生按钮。 */
.panel-rail,
.panel-rail * {
  box-sizing: border-box;
}
.panel-rail > .el-button + .el-button {
  margin-left: 0;
}
.panel-rail.properties-rail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  align-items: center;
  margin-top: 4px;
}
.panel-rail.palette-rail > .el-button {
  width: 28px;
  padding: 0;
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
  font-size: 14px;
}
@media (max-width: 850px) {
  .panel-rail.properties-rail {
    flex-direction: row;
    margin: 0;
  }
}
</style>
