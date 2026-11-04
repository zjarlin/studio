<template>
  <section v-loading="context.busy.value" class="assembly-workspace">
    <div v-if="section !== 'history'" class="assembly-toolbar">
      <div>
        <el-tag :type="config?.enabled ? 'success' : 'info'">{{
          config?.enabled
            ? '采集已启用'
            : context.kind === 'product'
              ? '产品模板'
              : '设备草稿 / 已停用'
        }}</el-tag>
        <span v-if="context.dirty.value" class="unsaved">有未保存的修改</span>
      </div>
      <div class="assembly-actions">
        <el-button v-if="section !== 'observations'" @click="reload">重新加载</el-button>
        <el-button v-if="section !== 'observations'" type="primary" @click="save(false)"
          >保存配置</el-button
        >
        <template v-if="context.kind === 'device'">
          <el-button v-if="!config?.enabled" type="success" @click="save(true)"
            >保存并启用采集</el-button
          >
          <el-button v-else type="danger" plain @click="stop">停止采集</el-button>
        </template>
      </div>
    </div>
    <component v-if="config" :is="panels[section]" ref="panelRef" :context="context" />
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { WorkspaceOwner } from '@iot/components/DetailWorkspacePanel/registry'
import { useAssembly } from './useAssembly'
import AssemblyModels from './AssemblyModels.vue'
import AssemblyComponents from './AssemblyComponents.vue'
import AssemblyConnections from './AssemblyConnections.vue'
import AssemblyPoints from './AssemblyPoints.vue'
import AssemblyActions from './AssemblyActions.vue'
import AssemblyEvents from './AssemblyEvents.vue'
import AssemblyObservations from './AssemblyObservations.vue'
import AssemblyHistory from './AssemblyHistory.vue'
const panels = {
  models: AssemblyModels,
  components: AssemblyComponents,
  connections: AssemblyConnections,
  points: AssemblyPoints,
  actions: AssemblyActions,
  events: AssemblyEvents,
  observations: AssemblyObservations,
  history: AssemblyHistory
}
const props = defineProps<{ owner: WorkspaceOwner; section: keyof typeof panels }>()
const emit = defineEmits<{ refresh: [] }>()
const context = useAssembly(props.owner)
const panelRef = ref<{ beforeLeave?: () => Promise<boolean> }>()
const config = computed(() => context.configuration.value)
watch(
  () => context.view.value?.revision,
  () => emit('refresh')
)
async function save(enable: boolean) {
  // 保存已启用设备时保留采集状态，停用由独立操作完成。
  await context.save(enable || !!config.value?.enabled)
  ElMessage.success('配置已保存')
}
async function stop() {
  await context.stop()
  ElMessage.success('已停止采集')
}
async function reload() {
  if ((await panelRef.value?.beforeLeave?.()) === false) return
  if (context.dirty.value) await ElMessageBox.confirm('重新加载会放弃未保存的修改。', '重新加载')
  await context.load()
}
async function beforeLeave() {
  if ((await panelRef.value?.beforeLeave?.()) === false) return false
  if (!context.dirty.value) return true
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
</style>
