<template>
  <div v-if="config" class="connections-panel">
    <div class="heading"><strong>设备连接</strong><div><el-button @click="showShared = true; loadShared()">复用已有连接</el-button><el-button type="primary" plain @click="addConnection">添加连接</el-button></div></div>
    <el-empty v-if="!config.connections.length" description="先添加连接，再为属性绑定协议地址" />
    <el-collapse v-model="opened">
      <el-collapse-item v-for="(connection, index) in config.connections" :key="connection.id" :name="connection.id">
        <template #title><strong>{{ connection.name || '未命名连接' }}</strong><el-tag size="small" class="protocol-tag">{{ connection.protocolCode }}</el-tag></template>
        <el-form label-width="100px">
          <el-row :gutter="20">
            <el-col :span="8"><el-form-item label="连接名称"><el-input v-model="connection.name" /></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="协议"><el-select v-model="connection.protocolCode" @change="selectProtocol(connection)"><el-option v-for="p in protocols" :key="p.code" :value="p.code" :label="p.name" /></el-select></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="驱动"><el-select v-model="connection.driverId" @change="selectDriver(connection)"><el-option v-for="d in context.drivers.value.filter((d) => d.code === connection.protocolCode)" :key="d.driverId" :value="d.driverId" :label="`${d.name} (${d.driverId})`" /></el-select></el-form-item></el-col>
          </el-row>
          <el-form-item label="连接地址"><el-input v-model="connection.connectionString" :placeholder="driver(connection)?.connectionExample" /></el-form-item>
          <el-row :gutter="20">
            <el-col :span="8"><el-form-item label="采集周期"><el-input-number v-model="connection.intervalMillis" :min="1000" :max="86400000" :step="1000" /><span class="unit">毫秒</span></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="通信超时"><el-input-number v-model="connection.timeoutMillis" :min="500" :max="60000" :step="500" /><span class="unit">毫秒</span></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="参与采集"><el-switch v-model="connection.enabled" /></el-form-item></el-col>
          </el-row>
          <el-form-item label="支持能力"><el-tag v-for="operation in driver(connection)?.operations" :key="operation" class="capability">{{ operation }}</el-tag></el-form-item>
          <el-form-item label="连接参数" v-if="driver(connection)?.options.length">
            <el-table :data="driver(connection)?.options" size="small" max-height="200"><el-table-column prop="name" label="参数" /><el-table-column prop="type" label="类型" /><el-table-column prop="defaultValue" label="默认值" /><el-table-column prop="description" label="说明" min-width="240" /></el-table>
          </el-form-item>
          <el-button type="danger" plain @click="removeConnection(index)">移除此连接及其点位绑定</el-button>
        </el-form>
      </el-collapse-item>
    </el-collapse>
    <div class="heading"><strong>属性点位</strong><span class="hint">物模型定义含义；读写地址按实际设备填写，按 y = a·x² + k·x + b 做工程值换算。</span><el-button @click="pointImportRef?.open()">批量导入</el-button></div>
    <template v-if="unmapped.length">
      <el-alert title="模型或组件标识已改变：请把原点位映射到新属性以延续历史，或移除该绑定。" type="warning" :closable="false" />
      <el-table :data="unmapped" border>
        <el-table-column prop="key" label="原属性标识" />
        <el-table-column label="映射为"><template #default="{ row }"><el-select :model-value="undefined" filterable @change="row.key = $event"><el-option v-for="property in properties.filter((p) => !binding(p.key))" :key="property.key" :value="property.key" :label="property.key" /></el-select></template></el-table-column>
        <el-table-column label="操作" width="120"><template #default="{ row }"><el-button link type="danger" @click="config.properties = config.properties.filter((p) => p !== row)">移除绑定</el-button></template></el-table-column>
      </el-table>
    </template>
    <el-table :data="properties" border>
      <el-table-column label="属性" min-width="180"><template #default="{ row }"><div>{{ row.title }}</div><small>{{ row.key }}</small></template></el-table-column>
      <el-table-column label="连接" min-width="170"><template #default="{ row }"><el-select :model-value="binding(row.key)?.connectionId" clearable @update:model-value="bind(row.key, $event)"><el-option v-for="c in config.connections" :key="c.id" :label="c.name" :value="c.id!" /></el-select></template></el-table-column>
      <el-table-column label="读地址" min-width="190"><template #default="{ row }"><el-input v-if="binding(row.key)" v-model="binding(row.key)!.readAddress" :disabled="row.schema.writeOnly" :placeholder="pointExample(row.key)" /></template></el-table-column>
      <el-table-column label="写地址" min-width="190"><template #default="{ row }"><el-input v-if="binding(row.key)" v-model="binding(row.key)!.writeAddress" :disabled="row.schema.readOnly" :placeholder="row.schema.readOnly ? '只读属性' : '留空不开放写入'" /></template></el-table-column>
      <el-table-column label="二次项 a" width="125"><template #default="{ row }"><el-input-number v-if="binding(row.key)" v-model="binding(row.key)!.quadratic" :controls="false" :disabled="!!binding(row.key)!.writeAddress" style="width: 95px" /></template></el-table-column>
      <el-table-column label="斜率 k" width="125"><template #default="{ row }"><el-input-number v-if="binding(row.key)" v-model="binding(row.key)!.scale" :controls="false" style="width: 95px" /></template></el-table-column>
      <el-table-column label="截距 b" width="125"><template #default="{ row }"><el-input-number v-if="binding(row.key)" v-model="binding(row.key)!.offset" :controls="false" style="width: 95px" /></template></el-table-column>
    </el-table>
    <el-dialog v-model="showShared" title="复用连接" width="650px" append-to-body>
      <el-alert title="复用后修改连接地址或周期，会影响所有使用它的设备。" type="info" :closable="false" />
      <el-table :data="shared" @row-click="attach"><el-table-column prop="name" label="名称" /><el-table-column prop="protocolCode" label="协议" /><el-table-column prop="driverId" label="驱动" /><el-table-column label="操作"><template #default>选择</template></el-table-column></el-table>
    </el-dialog>
    <AssemblyPointImportDialog
      ref="pointImportRef"
      :connections="config.connections"
      :property-keys="properties.map((p) => p.key)"
      :existing="config.properties"
      @apply="applyImportedPoints"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, ref, toRaw } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { AssemblyContext } from './useAssembly'
import type { ConnectionConfiguration } from './types'
import AssemblyPointImportDialog from './AssemblyPointImportDialog.vue'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value!)
const opened = ref<string[]>([]), showShared = ref(false), shared = ref<ConnectionConfiguration[]>([])
const pointImportRef = ref<InstanceType<typeof AssemblyPointImportDialog>>()
const protocols = computed(() => [...new Map(props.context.drivers.value.map((d) => [d.code, { code: d.code, name: d.name }])).values()])
const properties = computed(() => props.context.affordances.value.filter((p) => p.kind === 'PROPERTY'))
const unmapped = computed(() => config.value.properties.filter((p) => !properties.value.some((model) => model.key === p.key)))
const driver = (connection: ConnectionConfiguration) => props.context.drivers.value.find((d) => d.driverId === connection.driverId)
const binding = (key: string) => config.value.properties.find((p) => p.key === key)
const pointExample = (key: string) => { const connection = config.value.connections.find((c) => c.id === binding(key)?.connectionId); return connection ? driver(connection)?.addressExample : '' }
function addConnection() {
  const candidate = props.context.drivers.value.find((d) => d.code === 'modbus-tcp') || props.context.drivers.value[0]
  if (!candidate) return
  const id = `draft:${crypto.randomUUID()}`
  config.value.connections.push({ id, name: `连接 ${config.value.connections.length + 1}`, driverId: candidate.driverId, protocolCode: candidate.code, connectionString: candidate.connectionExample || '', timeoutMillis: 5000, intervalMillis: 5000, enabled: true })
  opened.value = [id]
}
function selectProtocol(connection: ConnectionConfiguration) { connection.driverId = props.context.drivers.value.find((d) => d.code === connection.protocolCode)!.driverId; selectDriver(connection) }
function selectDriver(connection: ConnectionConfiguration) { connection.connectionString = driver(connection)?.connectionExample || '' }
function bind(key: string, connectionId: string) {
  const existing = binding(key)
  if (!connectionId) { config.value.properties = config.value.properties.filter((p) => p.key !== key); return }
  if (existing) existing.connectionId = connectionId
  else config.value.properties.push({ id: props.context.view.value?.interactions.find((i) => i.kind === 'PROPERTY' && i.key === key)?.id, key, connectionId, scale: 1, offset: 0, quadratic: 0 })
}
async function removeConnection(index: number) {
  const target = config.value.connections[index]
  await ElMessageBox.confirm(`移除“${target.name}”的引用及点位绑定，历史数据保留。动作与事件中的引用也需调整。`, '移除连接')
  config.value.connections.splice(index, 1)
  config.value.properties = config.value.properties.filter((p) => p.connectionId !== target.id)
  config.value.actions = config.value.actions.filter((a) => a.connectionId !== target.id)
  config.value.events = config.value.events.filter((e) => e.connectionId !== target.id)
}
async function loadShared() { shared.value = await props.context.get<ConnectionConfiguration[]>('/connections') }
function attach(connection: ConnectionConfiguration) { if (!config.value.connections.some((c) => c.id === connection.id)) config.value.connections.push(structuredClone(toRaw(connection))); showShared.value = false }
function applyImportedPoints(points: Array<{ key: string; connectionId: string; readAddress?: string; writeAddress?: string; scale: number; offset: number; quadratic: number }>) {
  points.forEach((point) => {
    const existing = binding(point.key)
    const id = existing?.id ?? props.context.view.value?.interactions.find((i) => i.kind === 'PROPERTY' && i.key === point.key)?.id
    if (existing) {
      Object.assign(existing, point)
      return
    }
    config.value.properties.push({ ...point, id })
  })
}
</script>
<style scoped>
.connections-panel { display: grid; gap: 20px; }.heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }.hint, small { color: var(--el-text-color-secondary); }.protocol-tag, .unit { margin-left: 10px; }.capability { margin-right: 8px; }
</style>
