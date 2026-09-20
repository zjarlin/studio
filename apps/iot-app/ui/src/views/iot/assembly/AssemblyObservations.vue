<template>
  <div class="observations-panel">
    <div class="heading"><span>状态与最新值每 3 秒刷新</span><el-button :disabled="context.dirty.value" :loading="reading" @click="readOnce">立即读取已保存配置</el-button></div>
    <el-alert v-if="context.dirty.value" title="请先保存配置，再进行读取和控制。" type="warning" :closable="false" />
    <el-table :data="status" size="small"><el-table-column label="连接"><template #default="{ row }">{{ context.configuration.value?.connections.find((c) => c.id === row.connectionId)?.name }}</template></el-table-column><el-table-column prop="state" label="状态" /><el-table-column prop="lastSuccessAt" label="上次成功" /><el-table-column prop="error" label="错误" min-width="230" /></el-table>
    <el-table :data="latest" border>
      <el-table-column prop="sample.key" label="属性" min-width="210" /><el-table-column label="当前值"><template #default="{ row }">{{ format(row.sample.value) }}</template></el-table-column>
      <el-table-column label="原始值"><template #default="{ row }">{{ format(row.sample.rawValue) }}</template></el-table-column>
      <el-table-column prop="sample.quality" label="质量" /><el-table-column prop="sampledAt" label="采集时间" min-width="240" /><el-table-column prop="sample.error" label="错误" />
    </el-table>
    <el-collapse>
      <el-collapse-item title="写入属性与执行动作" name="control">
        <el-table :data="writable" border><el-table-column prop="key" label="可写属性" min-width="210" /><el-table-column label="写入值"><template #default="{ row }"><ValueEditor v-model="writeValues[row.key]" :schema="row.schema" /></template></el-table-column><el-table-column label="操作" width="125"><template #default="{ row }"><el-button type="warning" :disabled="!canOperate" :loading="operating === row.key" @click="execute('write', row.key, writeValues[row.key])">写入</el-button></template></el-table-column></el-table>
        <el-table :data="actions" border class="spaced"><el-table-column prop="key" label="动作" min-width="210" /><el-table-column label="输入参数"><template #default="{ row }"><ValueEditor v-if="row.schema.input" v-model="actionValues[row.key]" :schema="row.schema.input" /><span v-else>无需参数</span></template></el-table-column><el-table-column label="操作" width="125"><template #default="{ row }"><el-button type="warning" :disabled="!canOperate" :loading="operating === row.key" @click="execute('invoke', row.key, actionValues[row.key])">执行</el-button></template></el-table-column></el-table>
      </el-collapse-item>
      <el-collapse-item title="事件" name="events"><el-table :data="events" max-height="400"><el-table-column prop="key" label="事件" /><el-table-column prop="source" label="来源" /><el-table-column label="数据"><template #default="{ row }">{{ format(row.data) }}</template></el-table-column><el-table-column prop="receivedAt" label="接收时间" min-width="220" /></el-table></el-collapse-item>
      <el-collapse-item title="操作记录" name="operations"><el-table :data="records" max-height="400"><el-table-column prop="key" label="属性 / 动作" /><el-table-column prop="state" label="执行状态" /><el-table-column label="执行结果" min-width="350"><template #default="{ row }">{{ format(row.result) }}</template></el-table-column><el-table-column prop="createdAt" label="时间" min-width="220" /></el-table></el-collapse-item>
    </el-collapse>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AssemblyContext } from './useAssembly'
import type { Observation, OperationRecord, PropertySample } from './types'
import ValueEditor from './ValueEditor.vue'
const props = defineProps<{ context: AssemblyContext }>()
const latest = ref<Observation[]>([]), records = ref<OperationRecord[]>([])
const status = ref<{ connectionId: string; state: string; lastSuccessAt?: string; error?: string }[]>([])
const events = ref<{ id: string; key: string; source: string; data: unknown; receivedAt: string }[]>([])
const reading = ref(false), operating = ref('')
const writeValues = reactive<Record<string, unknown>>({}), actionValues = reactive<Record<string, unknown>>({})
const writable = computed(() => props.context.affordances.value.filter((p) => p.kind === 'PROPERTY' && !p.schema.readOnly && props.context.configuration.value?.properties.some((b) => b.key === p.key && b.writeAddress)))
const actions = computed(() => props.context.affordances.value.filter((a) => a.kind === 'ACTION' && props.context.configuration.value?.actions.some((b) => b.key === a.key)))
const canOperate = computed(() => !props.context.dirty.value && props.context.configuration.value?.enabled && !operating.value)
const format = (value: unknown) => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const pending = new Map<string, { body: string; requestKey: string }>()
let stopped = false, timer: ReturnType<typeof setTimeout> | undefined, after = '0'
async function refresh() {
  try {
    const result = await Promise.all([props.context.get<Observation[]>('/latest'), props.context.get<typeof status.value>('/status'), props.context.get<OperationRecord[]>('/operations'), props.context.get<typeof events.value>('/events', { after })])
    if (stopped) return
    latest.value = result[0]; status.value = result[1]; records.value = result[2]
    if (result[3].length) { after = result[3][result[3].length - 1].id; events.value = [...result[3].reverse(), ...events.value].slice(0, 500) }
  } finally { if (!stopped) timer = setTimeout(() => { refresh().catch(() => {}) }, 3000) }
}
async function readOnce() { reading.value = true; try { const values = await props.context.post<PropertySample[]>('/read'); latest.value = values.map((sample) => ({ id: sample.propertyId, sampledAt: new Date().toISOString(), sample })) } finally { reading.value = false } }
async function execute(kind: string, key: string, value: unknown) {
  await ElMessageBox.confirm(`将向实际设备${kind === 'write' ? '写入属性' : '执行动作'}“${key}”。`, '设备控制')
  const body = JSON.stringify({ expectedRevision: props.context.view.value?.revision, key, value: value ?? null })
  const previous = pending.get(`${kind}:${key}`)
  const requestKey = previous?.body === body ? previous.requestKey : crypto.randomUUID()
  pending.set(`${kind}:${key}`, { body, requestKey })
  operating.value = key
  try {
    const result = await props.context.post<OperationRecord>(`/${kind}`, { ...JSON.parse(body), requestKey })
    records.value = [result, ...records.value.filter((r) => r.id !== result.id)]
    if (result.state === 'PUBLISHED') { pending.delete(`${kind}:${key}`); ElMessage.info('指令已发布，请以设备反馈为准') }
    else if (result.state === 'SUCCEEDED') { pending.delete(`${kind}:${key}`); ElMessage.success('执行成功') }
    else ElMessage.warning(`执行状态：${result.state}，请查看操作记录后确认设备状态`)
  } finally { operating.value = '' }
}
onMounted(() => { writable.value.forEach((p) => { writeValues[p.key] = p.schema.default ?? (p.schema.type === 'boolean' ? false : p.schema.type === 'string' ? '' : 0) }); refresh().catch(() => {}) })
onBeforeUnmount(() => { stopped = true; if (timer) clearTimeout(timer) })
</script>
<style scoped>
.observations-panel { display: grid; gap: 18px; }.heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; }.spaced { margin-top: 16px; }
</style>
