<template>
  <section v-loading="vm.busy.value" class="simulator">
    <el-alert v-if="vm.error.value" :title="vm.error.value" type="error" :closable="false" />
    <div class="toolbar">
      <div><el-tag :type="vm.running.value ? 'success' : 'info'">{{ vm.running.value ? t('running') : t('stopped') }}</el-tag><span v-if="vm.dirty.value" class="unsaved">{{ t('unsaved') }}</span></div>
      <div class="actions"><el-button @click="reload">{{ t('reload') }}</el-button><el-button :disabled="vm.running.value" @click="file?.click()">{{ t('import') }}</el-button><el-button @click="exportConfig">{{ t('export') }}</el-button><el-button type="primary" :disabled="vm.running.value || !vm.config.value.points.length" @click="save">{{ t('save') }}</el-button>
        <el-button v-if="!vm.running.value" type="success" :disabled="vm.dirty.value || !vm.config.value.points.length" @click="vm.start">{{ t('start') }}</el-button><el-button v-else type="danger" plain @click="vm.stop">{{ t('stop') }}</el-button></div>
    </div>
    <input ref="file" type="file" accept="application/json,.json" hidden @change="importConfig" />
    <el-form inline label-width="90px" :disabled="vm.running.value">
      <el-form-item :label="t('protocol')"><el-select v-model="vm.config.value.protocol" @change="protocolChanged"><el-option v-for="p in vm.protocols.value" :key="p.code" :label="p.name" :value="p.code" /></el-select></el-form-item>
      <el-form-item v-if="(vm.selected.value?.transports.length || 0) > 1" label="传输方式"><el-select v-model="vm.config.value.transport"><el-option v-for="transport in vm.selected.value?.transports" :key="transport" :label="transport === 'serial' ? '串口' : 'TCP 帧传输'" :value="transport" /></el-select></el-form-item>
      <el-form-item v-if="vm.config.value.transport !== 'serial'" :label="t('host')"><el-input v-model="vm.config.value.host" /></el-form-item>
      <el-form-item v-if="vm.config.value.transport !== 'serial'" :label="t('port')"><el-input-number v-model="vm.config.value.port" :min="0" :max="65535" /><span class="hint">{{ t('automatic') }}</span></el-form-item>
      <el-form-item v-if="vm.config.value.protocol.startsWith('modbus')" :label="t('unit')"><el-input-number v-model="vm.config.value.unitId" :min="1" :max="247" /></el-form-item>
    </el-form>
    <SerialConfiguration v-if="vm.config.value.transport === 'serial' && vm.config.value.serial" v-model="vm.config.value.serial" :protocol="vm.config.value.protocol" :disabled="vm.running.value" />
    <p v-if="vm.selected.value" class="hint">模拟服务：{{ vm.selected.value.serverLibrary }}（SPI 发现）；可用客户端：{{ vm.selected.value.clientDriverIds.join('、') || '未安装' }}</p>
    <el-form v-if="vm.config.value.protocol === 'mqtt' && vm.config.value.mqtt" inline :disabled="vm.running.value">
      <el-form-item :label="t('publishInterval')"><el-input-number v-model="vm.config.value.mqtt.publishIntervalMillis" :min="0" :max="86400000" :step="100" /></el-form-item>
      <el-form-item label="QoS"><el-select v-model="vm.config.value.mqtt.qos"><el-option v-for="q in [0, 1, 2]" :key="q" :value="q" :label="String(q)" /></el-select></el-form-item>
      <el-form-item :label="t('retained')"><el-switch v-model="vm.config.value.mqtt.retained" /></el-form-item>
    </el-form>
    <el-alert v-if="vm.config.value.protocol === 'mqtt'" :title="t('messageHint')" :closable="false" />
    <el-alert :title="vm.selected.value?.addressHint || t('noPoints')" :closable="false" />
    <el-alert v-if="vm.running.value" :title="t('activeLock')" type="info" :closable="false" />
    <div class="toolbar"><strong>{{ t('server') }}</strong><div class="actions"><el-button v-for="template in vm.selected.value?.templates" :key="template.name" :disabled="vm.running.value" @click="applyTemplate(template.points)">{{ template.name }}</el-button><el-button :disabled="vm.running.value" @click="addPoint">{{ t('add') }}</el-button></div></div>
    <PointEditor :points="vm.config.value.points" :protocol="vm.selected.value" :disabled="vm.running.value" @remove="vm.config.value.points.splice($event, 1)" />
    <NativeConfiguration v-if="vm.config.value.protocol === 'opcua'" :configuration="vm.config.value" :running="vm.running.value" :execute="nativeOperation" @change="(key, value) => vm.config.value[key] = value" />
    <template v-if="vm.running.value">
      <el-descriptions border :column="1"><el-descriptions-item :label="t('endpoint')"><code class="endpoint">{{ vm.status.value.connectionString }}</code></el-descriptions-item></el-descriptions>
      <div class="toolbar"><strong>{{ t('client') }}</strong><div><el-button @click="vm.operation(vm.refresh)">{{ t('refresh') }}</el-button><el-button type="primary" @click="vm.operation(vm.read)">{{ t('read') }}</el-button></div></div>
      <p class="hint">{{ t('hint') }}</p>
      <el-table :data="vm.config.value.points" border>
        <el-table-column :label="t('name')" min-width="165"><template #default="{ row }"><strong>{{ row.name || row.identifier }}</strong><div class="hint">{{ row.description }}</div><code>{{ row.address }}</code></template></el-table-column>
        <el-table-column :label="t('live')" min-width="125"><template #default="{ row }"><el-tag v-if="typeof vm.status.value.values[row.identifier] === 'boolean'" :type="vm.status.value.values[row.identifier] ? 'success' : 'info'">{{ vm.status.value.values[row.identifier] ? 'ON' : 'OFF' }}</el-tag><span v-else>{{ showValue(vm.status.value.values[row.identifier]) }}</span></template></el-table-column>
        <el-table-column :label="t('editValue')" min-width="170"><template #default="{ row }"><ValueEditor v-model="vm.edits.value[row.identifier]" :schema="valueSchema(row)" /></template></el-table-column>
        <el-table-column min-width="230"><template #default="{ row }"><el-button size="small" @click="update(row.identifier)">{{ t('serverUpdate') }}</el-button><el-button size="small" type="primary" :disabled="!row.writable" @click="write(row.identifier)">{{ t('clientWrite') }}</el-button></template></el-table-column>
      </el-table>
    </template>
    <el-table v-if="vm.readings.value.length" :data="vm.readings.value"><el-table-column prop="key" :label="t('key')" /><el-table-column :label="t('value')"><template #default="{ row }">{{ showValue(row.value) }}</template></el-table-column><el-table-column prop="quality" :label="t('quality')" /><el-table-column prop="error" :label="t('error')" /></el-table>
    <div class="toolbar"><strong>{{ t('history') }}</strong><el-button link @click="vm.operation(vm.logs)">{{ t('refresh') }}</el-button></div>
    <el-table :data="vm.history.value" max-height="300"><el-table-column prop="kind" :label="t('kind')" width="170" /><el-table-column :label="t('payload')" min-width="300" show-overflow-tooltip><template #default="{ row }">{{ showValue(row.payload) }}</template></el-table-column><el-table-column prop="observedAt" :label="t('time')" width="245" /></el-table>
  </section>
</template>
<script setup lang="ts">
import { ref, toRaw } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { WorkspaceOwner } from '@/components/DetailWorkspacePanel/registry'
import ValueEditor from '../assembly/ValueEditor.vue'
import PointEditor from './PointEditor.vue'
import NativeConfiguration from './NativeConfiguration.vue'
import SerialConfiguration from './SerialConfiguration.vue'
import { serialDefaults } from './types'
import { useSimulator } from './useSimulator'
import { useSimulatorMessages } from './messages'
import { valueSchema, showValue } from './values'
import type { SimulatorPoint } from './types'
const emit = defineEmits<{ refresh: [] }>()
const props = defineProps<{ owner: WorkspaceOwner }>()
const vm = useSimulator(props.owner.id), { t } = useSimulatorMessages(), file = ref<HTMLInputElement>()
async function reload() { if (await vm.beforeLeave()) await vm.load() }
async function save() { await vm.save(); emit('refresh'); ElMessage.success(t('saved')) }
async function update(key: string) { await vm.operation(() => vm.update(key)); ElMessage.success(t('updated')) }
async function write(key: string) { const results = await vm.operation(() => vm.write(key)); if (results.every(r => r.quality === 'OK')) ElMessage.success(t(vm.config.value.protocol === 'mqtt' ? 'published' : 'wrote')); else ElMessage.warning(t('uncertain')) }
function protocolChanged() { vm.config.value.transport = vm.selected.value?.transports[0]; vm.config.value.serial = serialDefaults(); vm.config.value.points = []; vm.config.value.actions = []; vm.config.value.events = []; vm.config.value.mqtt ||= { publishIntervalMillis: 1000, qos: 1, retained: true } }
async function applyTemplate(points: SimulatorPoint[]) {
  if (vm.config.value.points.length) await ElMessageBox.confirm('使用模板将替换当前点位。', '点位模板')
  vm.config.value.points = structuredClone(toRaw(points))
}
function addPoint() {
  const p = vm.selected.value
  if (!p) return
  let index = vm.config.value.points.length + 1
  while (vm.config.value.points.some(p => p.identifier === `point${index}`)) index++
  vm.config.value.points.push({ identifier: `point${index}`, name: '', description: '', address: '', value: p.valueExample, writable: true, dataType: ['opcua', 'mqtt'].includes(p.code) ? 'Double' : 'INT' })
}
async function nativeOperation(path: string, data: unknown) { const result = await vm.operation(() => vm.post(path, data)); await vm.refresh(); await vm.logs(); return result }
async function importConfig(event: Event) {
  const input = event.target as HTMLInputElement, selected = input.files?.[0]
  if (!selected) return
  try {
    const parsed = JSON.parse(await selected.text())
    if (!vm.protocols.value.some(p => p.code === parsed.protocol) || !Array.isArray(parsed.points)) throw new Error(t('invalid'))
    vm.config.value = { host: '127.0.0.1', port: 0, unitId: 1, actions: [], events: [], mqtt: { publishIntervalMillis: 1000, qos: 1, retained: true }, ...parsed, transport: parsed.transport || vm.protocols.value.find(p => p.code === parsed.protocol)?.transports[0], serial: { ...serialDefaults(), ...parsed.serial } }
  } catch (error: any) { ElMessage.error(error.message) } finally { input.value = '' }
}
function exportConfig() {
  const blob = new Blob([JSON.stringify(vm.config.value, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = 'simulator.json'; a.click(); URL.revokeObjectURL(url)
}
defineExpose({ beforeLeave: vm.beforeLeave })
</script>
<style scoped>
.simulator { display: grid; gap: 16px; }.toolbar, .actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }.unsaved { margin-left: 12px; color: var(--el-color-warning); }.hint { color: var(--el-text-color-secondary); font-size: 13px; }.endpoint { overflow-wrap: anywhere; user-select: all; }.el-form--inline :deep(.el-select) { width: 230px; }.el-form--inline :deep(.el-input) { max-width: 240px; }
</style>
