<script setup lang="ts">
import type { ScadaAction } from '@scada-kernel/types/scada'
import PanelInput from './PanelInput.vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 弹窗动作的标题与正文；只负责这两个字段，保存与校验仍由事件绑定编辑器统一处理。
defineProps<{ action: ScadaAction; editing: boolean }>()
const emit = defineEmits<{ update: [patch: Partial<ScadaAction>] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
</script>

<template>
    <div class="dialog-action">
        <PanelInput :model-value="action.title ?? ''" :disabled="!editing"
            :placeholder="t('actionDialogTitle')"
            @change="(value: string) => emit('update', { title: value })" />
        <PanelInput type="textarea" :rows="3" :model-value="action.message ?? ''" :disabled="!editing"
            :placeholder="t('actionMessage')"
            @change="(value: string) => emit('update', { message: value })" />
    </div>
</template>

<style scoped>
.dialog-action {
    display: grid;
    grid-column: 1 / -1;
    gap: 4px;
}
</style>
