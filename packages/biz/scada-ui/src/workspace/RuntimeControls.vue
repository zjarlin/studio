<script setup lang="ts">
import { Close, FullScreen } from '@element-plus/icons-vue'
import { useI18n } from '../host/i18n'

// 独立运行态下不显示工作台工具栏，退出与全屏只留这一处入口；
// 由画面工作台与大屏工作台共用，避免各自实现一套运行态按钮。
defineProps<{ fullscreen: boolean }>()
const emit = defineEmits<{ fullscreen: []; exit: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="runtime-controls" role="group" :aria-label="t('scada.runControls')">
    <ElButton size="small" :icon="FullScreen" @click="emit('fullscreen')">
      {{ t(fullscreen ? 'scada.exitFullscreen' : 'scada.fullscreen') }}
    </ElButton>
    <ElButton size="small" type="primary" :icon="Close" @click="emit('exit')">
      {{ t('scada.exitRun') }}
    </ElButton>
  </div>
</template>

<style scoped>
/* 浮在运行内容右上角，不参与画布布局；悬停时才完全显现，避免遮挡运行画面。 */
.runtime-controls {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 10;
  display: flex;
  gap: 8px;
  opacity: 0.65;
  transition: opacity 0.2s;
}

.runtime-controls:hover,
.runtime-controls:focus-within {
  opacity: 1;
}
</style>
