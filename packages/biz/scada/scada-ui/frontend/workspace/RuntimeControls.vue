<script setup lang="ts">
import { Close, FullScreen } from '@element-plus/icons-vue';
import { useI18n } from '@scada-host/host/i18n';

// 独立运行态下不显示工作台工具栏，退出与全屏只留这一处入口；
// 由画面工作台与大屏工作台共用，避免各自实现一套运行态按钮。
//
// 已经在浏览器全屏时不再给「退出全屏」按钮：运行态下退出全屏会触发
// useProjectWorkspace 的 updateFullscreen → exitRuntime，结果与「退出运行」完全相同，
// 两颗按钮同效只会让人不知道该点哪个。全屏入口只在「没全屏、需要手动进全屏」时出现
// （深链接进运行态拿不到用户手势，浏览器会拒绝自动全屏）。
defineProps<{ fullscreen: boolean }>()
const emit = defineEmits<{ fullscreen: []; exit: [] }>()
const { t } = useI18n()
</script>

<template>
    <div class="runtime-controls" role="group" :aria-label="t('scada.runControls')">
        <ElButton v-if="!fullscreen" size="small" :icon="FullScreen" @click="emit('fullscreen')">
            {{ t('scada.fullscreen') }}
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
