<template>
    <section v-loading="context.busy.value || saving" class="assembly-workspace">
        <div v-if="section !== 'history'" class="assembly-toolbar">
            <div>
                <el-tag :type="config?.enabled ? 'success' : 'info'">{{
                    config?.enabled
                        ? '采集已启用'
                        : context.kind === 'product'
                            ? '产品模板'
                    : '设备草稿 / 已停用'
                    }}</el-tag>
                <span v-if="dirty" class="unsaved">有未保存的修改</span>
            </div>
            <div class="assembly-actions">
                <el-button v-if="section !== 'observations'" @click="reload">重新加载</el-button>
                <el-button v-if="section !== 'observations'" type="primary" @click="save(false)">保存配置</el-button>
                <template v-if="context.kind === 'device'">
                    <el-button v-if="!config?.enabled" type="success" :disabled="dirty || saving"
                        @click="save(true)">启用采集</el-button>
                    <el-button v-else type="danger" plain @click="stop">停止采集</el-button>
                </template>
            </div>
        </div>
        <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" class="save-error" />
        <component v-if="config" :is="panels[section]" ref="panelRef" :context="context" />
    </section>
</template>
<script setup lang="ts">
import type { WorkspaceOwner } from '@ui-kit/components/high-level/detail-workspace-panel/registry'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'
import AssemblyAccess from './access/AssemblyAccess.vue'
import ComponentAssembly from './components/ComponentAssembly.vue'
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
    history: AssemblyHistory
}
const props = defineProps<{ owner: WorkspaceOwner; section: keyof typeof panels }>()
const emit = defineEmits<{ refresh: [] }>()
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
        ElMessage.success('配置已保存')
    } catch (cause) {
        saveError.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        saving.value = false
    }
}
async function stop() {
    await context.stop()
    ElMessage.success('已停止采集')
}
async function reload() {
    if ((await panelRef.value?.beforeLeave?.()) === false) return
    if (dirty.value) {
        try {
            await ElMessageBox.confirm('重新加载会放弃未保存的修改。', '重新加载')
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
        await ElMessageBox.confirm('此页有未保存的配置，离开会放弃修改。', '未保存的配置', {
            confirmButtonText: '放弃并离开',
            cancelButtonText: '继续编辑',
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
    min-height: 480px;
}

.assembly-toolbar,
.assembly-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.assembly-toolbar {
    margin-bottom: 20px;
}

.unsaved {
    margin-left: 12px;
    color: var(--el-color-warning);
}

.save-error {
    margin-bottom: 16px;
}
</style>
