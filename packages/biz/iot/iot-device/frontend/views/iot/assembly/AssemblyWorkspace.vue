<template>
    <section v-loading="context.busy.value || saving" class="assembly-workspace">
        <header v-if="section !== 'history' && section !== 'computed'" class="assembly-toolbar">
            <div class="status">
                <UiTag
                    :type="config?.enabled ? 'success' : 'info'"
                    effect="light"
                    round
                    size="small"
                >
                    {{
                        config?.enabled
                            ? t('iotAssembly.statusEnabled')
                            : context.kind === 'product'
                              ? t('iotAssembly.statusProductTemplate')
                              : t('iotAssembly.statusDraft')
                    }}
                </UiTag>
                <span v-if="dirty" class="unsaved">
                    <UiIcon class="unsaved-icon"><Icon name="ep:edit-pen" /></UiIcon>
                    {{ t('iotAssembly.unsavedChanges') }}
                </span>
            </div>
            <div class="assembly-actions">
                <UiButton v-if="section !== 'observations'" :icon="'ep:refresh'" @click="reload">
                    {{ t('iotAssembly.reloadPanel') }}
                </UiButton>
                <UiButton
                    v-if="section !== 'observations'"
                    type="primary"
                    :icon="'ep:check'"
                    :loading="saving"
                    @click="save(false)"
                >
                    {{ t('iotAssembly.saveConfiguration') }}
                </UiButton>
                <template v-if="context.kind === 'device'">
                    <UiButton
                        v-if="!config?.enabled"
                        type="success"
                        :icon="'ep:video-play'"
                        :disabled="dirty || saving"
                        @click="save(true)"
                        >{{ t('iotAssembly.enableCollection') }}</UiButton
                    >
                    <UiButton v-else type="danger" plain :icon="'ep:video-pause'" @click="stop">
                        {{ t('iotAssembly.stopCollection') }}
                    </UiButton>
                </template>
            </div>
        </header>
        <UiAlert
            v-if="saveError"
            :title="saveError"
            type="error"
            :closable="false"
            show-icon
            class="save-error"
        />
        <!-- 计算点位不读装配配置：设备还没装配过、`config` 为空时也要能进这一页
             （没有测点就配不出公式，但页面本身不该是一片空白）。 -->
        <component v-if="config || section === 'computed'" :is="panels[section]" ref="panelRef"
            :context="context" />
    </section>
</template>
<script setup lang="ts">
import type { WorkspaceOwner } from '@zjarlin/ui-compose/detail-workspace-panel/registry'
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiMessage, UiMessageBox, UiTag, UiIcon, UiButton, UiAlert } from '@zjarlin/ui-overlay'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AssemblyAccess from './access/AssemblyAccess.vue'
import ComponentAssembly from './components/ComponentAssembly.vue'
import ComputedPoints from './computed/ComputedPoints.vue'
import AssemblyActions from './control/AssemblyActions.vue'
import AssemblyEvents from './control/AssemblyEvents.vue'
import AssemblyHistory from './history/AssemblyHistory.vue'
import AssemblyObservations from './observations/AssemblyObservations.vue'
import { useAssembly } from './shared/useAssembly.ts'
import AssemblyModels from './thing-model/AssemblyModels.vue'
const panels = {
    models: AssemblyModels,
    components: ComponentAssembly,
    access: AssemblyAccess,
    actions: AssemblyActions,
    events: AssemblyEvents,
    observations: AssemblyObservations,
    history: AssemblyHistory,
    // 唯一不参与装配保存的页签：读写的是 `iot_computed_point` 那张表。
    computed: ComputedPoints
}
const props = defineProps<{
    owner: WorkspaceOwner
    section: keyof typeof panels
}>()
const emit = defineEmits<{ refresh: [] }>()
const { t } = useI18n()
const context = useAssembly(props.owner)
const panelRef = ref<{
    beforeLeave?: () => Promise<boolean>
    dirty?: boolean
    validate?: () => boolean
    save?: () => Promise<boolean | undefined>
    load?: () => Promise<void | undefined>
}>()
const saving = ref(false)
const saveError = ref('')
const dirty = computed(() => context.dirty.value || panelRef.value?.dirty || false)
const config = computed(() => context.configuration.value)
watch(
    () => context.view.value?.revision,
    () => emit('refresh')
)
async function save(enable: boolean) {
    if (saving.value || context.busy.value || panelRef.value?.validate?.() === false) return
    saving.value = true
    saveError.value = ''
    try {
        // 同一入口先校验，再保存装配与接入；旧接口尚不提供跨聚合事务。
        await context.save(enable || !!config.value?.enabled)
        if ((await panelRef.value?.save?.()) === false) return
        UiMessage.success(t('iotAssembly.saved'))
    } catch (cause) {
        saveError.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        saving.value = false
    }
}
async function stop() {
    await context.stop()
    UiMessage.success(t('iotAssembly.stopped'))
}
async function reload() {
    if ((await panelRef.value?.beforeLeave?.()) === false) return
    if (dirty.value) {
        try {
            await UiMessageBox.confirm(
                t('iotAssembly.reloadConfirm'),
                t('iotAssembly.reloadPanel'),
                {
                    type: 'warning'
                }
            )
        } catch {
            return
        }
    }
    await context.load()
    await panelRef.value?.load?.()
}
async function beforeLeave() {
    if ((await panelRef.value?.beforeLeave?.()) === false) return false
    if (!dirty.value) return true
    try {
        await UiMessageBox.confirm(t('iotAssembly.leaveConfirm'), t('iotAssembly.leaveTitle'), {
            confirmButtonText: t('iotAssembly.leaveDiscard'),
            cancelButtonText: t('iotAssembly.leaveKeep'),
            type: 'warning'
        })
        return true
    } catch {
        return false
    }
}
defineExpose({ beforeLeave })
onMounted(context.load)
</script>
<style scoped>
.assembly-workspace {
    display: grid;
    gap: 16px;
    min-height: 480px;
}

.assembly-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
    background: var(--el-bg-color);
}

.status,
.assembly-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.unsaved {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--el-color-warning-dark-2);
    background: var(--el-color-warning-light-9);
}

.unsaved-icon {
    font-size: 13px;
}

.save-error {
    margin: 0;
}

@media (max-width: 767.9px) {
    .assembly-toolbar {
        align-items: stretch;
    }

    .assembly-actions :deep(.el-button) {
        flex: 1 1 auto;
    }
}
</style>
