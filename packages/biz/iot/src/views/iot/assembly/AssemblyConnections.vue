<template>
  <div v-if="config" class="connections-panel">
    <ProtocolIngestionPanel ref="ingestionRef" :owner="context.owner" />
    <div class="heading"
      ><strong>设备连接</strong
      ><div
        ><el-button @click="showShared = true; loadShared()"
          >复用已有连接</el-button
        ><el-button type="primary" plain @click="addConnection">添加连接</el-button></div
      ></div
    >
    <el-empty v-if="!config.connections.length" description="先添加连接，再为属性绑定协议地址" />
    <el-collapse v-model="opened">
      <el-collapse-item
        v-for="(connection, index) in config.connections"
        :key="connection.id"
        :name="connection.id"
      >
        <template #title
          ><strong>{{ connection.name || '未命名连接' }}</strong
          ><el-tag size="small" class="protocol-tag">{{
            connection.protocolCode
          }}</el-tag></template
        >
        <el-form label-width="100px">
          <el-row :gutter="20">
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="连接名称"><el-input v-model="connection.name" /></el-form-item
            ></el-col>
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="协议"
                ><el-select v-model="connection.protocolCode" @change="selectProtocol(connection)"
                  ><el-option
                    v-for="p in protocols"
                    :key="p.code"
                    :value="p.code"
                    :label="p.name" /></el-select></el-form-item
            ></el-col>
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="驱动"
                ><el-select v-model="connection.driverId" @change="selectDriver(connection)"
                  ><el-option
                    v-for="d in context.drivers.value.filter(
                      (d) => d.code === connection.protocolCode
                    )"
                    :key="d.driverId"
                    :value="d.driverId"
                    :label="`${d.name} (${d.driverId})`" /></el-select></el-form-item
            ></el-col>
          </el-row>
          <el-form-item label="连接地址"
            ><el-input
              v-model="connection.connectionString"
              :placeholder="driver(connection)?.connectionExample"
          /></el-form-item>
          <ModbusConnectionParameters
            v-if="['modbus-rtu', 'modbus-ascii'].includes(connection.protocolCode)"
            v-model="connection.connectionString"
            :protocol-code="connection.protocolCode"
          />
          <el-row :gutter="20">
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="采集周期"
                ><el-input-number
                  v-model="connection.intervalMillis"
                  :min="1000"
                  :max="86400000"
                  :step="1000"
                /><span class="unit">毫秒</span></el-form-item
              ></el-col
            >
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="通信超时"
                ><el-input-number
                  v-model="connection.timeoutMillis"
                  :min="500"
                  :max="60000"
                  :step="500"
                /><span class="unit">毫秒</span></el-form-item
              ></el-col
            >
            <el-col :xs="24" :sm="12" :lg="8"
              ><el-form-item label="参与采集"
                ><el-switch v-model="connection.enabled" /></el-form-item
            ></el-col>
          </el-row>
          <el-form-item label="支持能力"
            ><el-tag
              v-for="operation in driver(connection)?.operations"
              :key="operation"
              class="capability"
              >{{ operation }}</el-tag
            ></el-form-item
          >
          <ConnectionOptions
            v-model="connection.connectionString"
            :driver="driver(connection)"
            :protocol-code="connection.protocolCode"
          />
          <SshTunnelPanel v-model="connection.connectionString" />
          <el-button type="danger" plain @click="removeConnection(index)"
            >移除此连接及其点位绑定</el-button
          >
        </el-form>
      </el-collapse-item>
    </el-collapse>
    <el-dialog v-model="showShared" title="复用连接" width="650px" append-to-body>
      <el-alert
        title="复用后修改连接地址或周期，会影响所有使用它的设备。"
        type="info"
        :closable="false"
      />
      <el-table :data="shared" @row-click="attach"
        ><el-table-column prop="name" label="名称" /><el-table-column
          prop="protocolCode"
          label="协议"
        /><el-table-column prop="driverId" label="驱动" /><el-table-column label="操作"
          ><template #default>选择</template></el-table-column
        ></el-table
      >
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, toRaw } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { AssemblyContext } from './useAssembly'
import type { ConnectionConfiguration } from './types'
import ModbusConnectionParameters from './ModbusConnectionParameters.vue'
import ConnectionOptions from './ConnectionOptions.vue'
import SshTunnelPanel from './SshTunnelPanel.vue'
import ProtocolIngestionPanel from '../ingestion/ProtocolIngestionPanel.vue'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value!)
const ingestionRef = ref<{ dirty: boolean; validate: () => boolean; save: () => Promise<boolean>; load: () => Promise<void> }>()
defineExpose({
  dirty: computed(() => ingestionRef.value?.dirty || false),
  validate: () => ingestionRef.value?.validate() ?? false,
  save: () => ingestionRef.value?.save(),
  load: () => ingestionRef.value?.load()
})
const opened = ref<string[]>([]),
  showShared = ref(false),
  shared = ref<ConnectionConfiguration[]>([])
const protocols = computed(() => [
  ...new Map(
    props.context.drivers.value.map((d) => [d.code, { code: d.code, name: d.name }])
  ).values()
])
const driver = (connection: ConnectionConfiguration) =>
  props.context.drivers.value.find((d) => d.driverId === connection.driverId)
function addConnection() {
  const candidate =
    props.context.drivers.value.find((d) => d.code === 'modbus-tcp') ||
    props.context.drivers.value[0]
  if (!candidate) return
  const id = `draft:${crypto.randomUUID()}`
  config.value.connections.push({
    id,
    name: `连接 ${config.value.connections.length + 1}`,
    driverId: candidate.driverId,
    protocolCode: candidate.code,
    connectionString: candidate.connectionExample || '',
    timeoutMillis: 5000,
    intervalMillis: 5000,
    enabled: true
  })
  opened.value = [id]
}
function selectProtocol(connection: ConnectionConfiguration) {
  connection.driverId = props.context.drivers.value.find(
    (d) => d.code === connection.protocolCode
  )!.driverId
  selectDriver(connection)
}
function selectDriver(connection: ConnectionConfiguration) {
  connection.connectionString = driver(connection)?.connectionExample || ''
}
async function removeConnection(index: number) {
  const target = config.value.connections[index]
  await ElMessageBox.confirm(
    `移除“${target.name}”的引用及点位绑定，历史数据保留。动作、事件页中的引用也需调整。`,
    '移除连接'
  )
  config.value.connections.splice(index, 1)
  config.value.properties = config.value.properties.filter((p) => p.connectionId !== target.id)
  config.value.actions = config.value.actions.filter((a) => a.connectionId !== target.id)
  config.value.events = config.value.events.filter((e) => e.connectionId !== target.id)
}
async function loadShared() {
  shared.value = await props.context.get<ConnectionConfiguration[]>('/connections')
}
function attach(connection: ConnectionConfiguration) {
  if (!config.value.connections.some((c) => c.id === connection.id))
    config.value.connections.push(structuredClone(toRaw(connection)))
  showShared.value = false
}
</script>
<style scoped>
.connections-panel {
  display: grid;
  gap: 20px;
}
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
}
.hint,
small {
  color: var(--el-text-color-secondary);
}
.protocol-tag,
.unit {
  margin-left: 10px;
}
.capability {
  margin-right: 8px;
}
.heading {
  flex-wrap: wrap;
}
.heading strong,
.unit {
  white-space: nowrap;
}
.heading > div {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.heading :deep(.el-button + .el-button) {
  margin-left: 0;
}
.el-form .el-select {
  width: 100%;
}
.el-form .el-input-number {
  max-width: calc(100% - 44px);
}
</style>
