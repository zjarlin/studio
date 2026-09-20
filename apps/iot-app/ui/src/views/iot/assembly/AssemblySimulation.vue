<template>
  <div class="simulation-links">
    <el-alert title="模拟器在「设备管理 → 设备模拟器」中独立管理。可从当前连接生成点位配置，也可关联已有实例。" :closable="false" />
    <el-alert v-if="context.dirty.value" title="请先保存装配配置。" type="warning" :closable="false" />
    <el-form inline>
      <el-form-item label="当前连接"><el-select v-model="connectionId"><el-option v-for="c in available" :key="c.id" :value="c.id!" :label="`${c.name} (${c.protocolCode})`" /></el-select></el-form-item>
      <el-form-item label="已有模拟器"><el-select v-model="simulatorId" filterable><el-option v-for="s in simulators" :key="s.id" :value="String(s.id)" :label="s.name" /></el-select></el-form-item>
      <el-button :disabled="!connectionId || !simulatorId || context.dirty.value" @click="bind">关联</el-button>
      <el-button type="primary" :disabled="!connectionId || context.dirty.value" :loading="busy" @click="create">从此连接创建模拟器</el-button>
    </el-form>
    <el-table :data="links" border>
      <el-table-column label="连接"><template #default="{ row }">{{ available.find(c => c.id === row.connectionId)?.name || '连接已移除' }}</template></el-table-column>
      <el-table-column prop="name" label="模拟器" />
      <el-table-column label="操作" min-width="260"><template #default="{ row }"><el-button link type="primary" @click="editor?.open('update', row.simulatorId)">编辑模拟器</el-button><el-button link :disabled="context.dirty.value || !available.some(c => c.id === row.connectionId)" @click="useEndpoint(row)">使用模拟地址</el-button></template></el-table-column>
    </el-table>
    <IotSimulatorDetail ref="editor" @success="load" />
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import request from '@/config/axios'
import IotSimulatorDetail from '@/views/generated/IotSimulator/IotSimulatorDetail.vue'
import * as SimulatorApi from '@/views/generated/IotSimulator/IotSimulatorApi'
import type { AssemblyContext } from './useAssembly'
import type { SimulatorPoint } from '../simulator/types'
import { serialDefaults } from '../simulator/types'
const props = defineProps<{ context: AssemblyContext }>()
const connectionId = ref(''), simulatorId = ref(''), busy = ref(false), editor = ref<InstanceType<typeof IotSimulatorDetail>>()
const simulators = ref<{ id: string | number; name: string }[]>([]), links = ref<{ connectionId: string; simulatorId: string; name: string }[]>([])
const available = computed(() => props.context.configuration.value?.connections.filter(c => props.context.simulators.value.some(s => s.code === c.protocolCode)) || [])
const owner = computed(() => ({ kind: props.context.kind.toUpperCase(), id: props.context.view.value?.owner.id }))
async function load() {
  const page = await SimulatorApi.getIotSimulatorPage({ pageNo: 1, pageSize: 100 })
  simulators.value = page.list as typeof simulators.value
  links.value = await request.get({ url: '/iot/simulator/runtime/links', params: { ownerKind: owner.value.kind, ownerId: owner.value.id } })
}
async function bind() {
  links.value = await request.put({ url: '/iot/simulator/runtime/links', data: { owner: owner.value, connectionId: connectionId.value, simulatorId: simulatorId.value, expectedRevision: props.context.view.value?.revision } })
  ElMessage.success('已关联模拟器')
}
async function create() {
  busy.value = true
  let createdId: string | number | undefined
  try {
    const target = available.value.find(c => c.id === connectionId.value)!
    const points = new Map<string, SimulatorPoint>()
    for (const property of props.context.configuration.value!.properties.filter(p => p.connectionId === target.id)) {
      const schema = props.context.affordances.value.find(a => a.key === property.key)?.schema
      const initial = schema?.default ?? (schema?.type === 'boolean' ? false : schema?.type === 'string' ? '' : 0)
      if (target.protocolCode === 'mqtt') {
        if (!property.readAddress) throw new Error('MQTT 模拟点需要遥测反馈地址，请先配置读取主题。')
        points.set(property.readAddress, { identifier: property.key, address: property.readAddress, writeAddress: property.writeAddress || undefined,
          value: initial, writable: !!property.writeAddress && !schema?.readOnly, name: String(schema?.title || property.key), description: String(schema?.description || ''),
          dataType: schema?.type === 'boolean' ? 'Boolean' : schema?.type === 'string' ? 'String' : 'Double' })
        continue
      }
      for (const address of [property.readAddress, property.writeAddress].filter(Boolean) as string[]) {
        if (points.has(address)) {
          if (property.writeAddress === address) points.get(address)!.writable = true
          continue
        }
        points.set(address, { identifier: address === property.readAddress ? property.key : `${property.key}__write`, address, value: initial, writable: !schema?.readOnly || address === property.writeAddress, name: String(schema?.title || property.key), description: String(schema?.description || ''), dataType: target.protocolCode === 'opcua' ? (schema?.type === 'boolean' ? 'Boolean' : schema?.type === 'string' ? 'String' : 'Double') : address.split(':').at(-1)?.split('[')[0] })
      }
    }
    if (!points.size) { ElMessage.warning('此连接尚未配置点位'); return }
    const record = await SimulatorApi.createIotSimulator({ name: `${target.name} 模拟器`, description: `由连接「${target.name}」生成；后续独立维护。` })
    createdId = record.id
    const options = new URLSearchParams(target.connectionString.split('?')[1] || '')
    const unitId = Number(options.get('default-unit-identifier') || 1)
    const sourceTransport = target.connectionString.split(':')[1]
    const supported = props.context.simulators.value.find(p => p.code === target.protocolCode)!.transports
    const transport = supported.includes(sourceTransport) ? sourceTransport : supported[0]
    const serial = { ...serialDefaults(), baudRate: Number(options.get('serial.baud-rate') || 9600),
      dataBits: Number(options.get('serial.data-bits') || 8), stopBits: Number(options.get('serial.stop-bits') || 1), parity: options.get('serial.parity') || 'none' }
    await request.put({ url: '/iot/simulator/runtime/configuration', params: { id: createdId }, data: { expectedRevision: '0', configuration: { protocol: target.protocolCode, transport, serial, points: [...points.values()], host: '127.0.0.1', port: 0, unitId, actions: [], events: [] } } })
    simulatorId.value = String(createdId)
    await bind(); await load(); editor.value?.open('update', createdId)
  } catch (error) {
    if (createdId) await SimulatorApi.deleteIotSimulator(createdId)
    throw error
  } finally { busy.value = false }
}
async function useEndpoint(link: typeof links.value[number]) {
  const state = await request.get<{ state: string; connectionString?: string }>({ url: '/iot/simulator/runtime/status', params: { id: link.simulatorId } })
  if (state.state !== 'RUNNING' || !state.connectionString) { ElMessage.warning('请先启动模拟器'); return }
  await ElMessageBox.confirm('将把此连接地址改为模拟器地址并保存。设备已启用采集时，模拟数据会进入正常采集历史。', '使用模拟地址')
  const target = props.context.configuration.value!.connections.find(c => c.id === link.connectionId)!
  target.connectionString = state.connectionString
  await props.context.save()
  ElMessage.success('已保存模拟连接地址')
}
onMounted(async () => { connectionId.value = available.value[0]?.id || ''; await load() })
</script>
<style scoped>
.simulation-links { display: grid; gap: 18px; }.simulation-links :deep(.el-select) { width: 280px; }
</style>
