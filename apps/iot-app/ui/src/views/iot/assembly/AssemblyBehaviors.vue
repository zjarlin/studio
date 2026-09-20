<template>
  <div v-if="config" class="behaviors-panel">
    <el-alert title="动作可绑定原生方法，也可按顺序写入、等待反馈和延时。多个步骤不保证原子执行；失败时保留已完成步骤。" type="info" :closable="false" />
    <div class="heading"><strong>动作绑定</strong><el-select placeholder="添加模型动作" @change="addAction"><el-option v-for="a in availableActions" :key="a.key" :value="a.key" :label="`${a.title} (${a.key})`" /></el-select></div>
    <el-collapse>
      <el-collapse-item v-for="(action, index) in config.actions" :key="action.key" :title="action.key" :name="action.key">
        <el-form label-width="100px">
          <el-form-item label="执行方式"><el-radio-group :model-value="action.methodAddress != null ? 'native' : 'steps'" @update:model-value="setMode(action, $event)"><el-radio value="steps">顺序步骤</el-radio><el-radio value="native">原生方法</el-radio></el-radio-group></el-form-item>
          <template v-if="action.methodAddress != null">
            <el-form-item label="连接"><el-select v-model="action.connectionId"><el-option v-for="c in nativeConnections('INVOKE')" :key="c.id" :value="c.id!" :label="c.name" /></el-select></el-form-item>
            <el-form-item label="对象地址"><el-input v-model="action.objectAddress" placeholder="ns=2;s=Device" /></el-form-item>
            <el-form-item label="方法地址"><el-input v-model="action.methodAddress" placeholder="ns=2;s=Reset" /></el-form-item>
            <el-form-item label="参数顺序"><el-select v-model="action.argumentKeys" multiple allow-create filterable default-first-option placeholder="对象参数按此顺序传入" /></el-form-item>
          </template>
          <template v-else>
            <el-table :data="action.steps" border>
              <el-table-column label="步骤" width="130"><template #default="{ row }"><el-select v-model="row.kind"><el-option value="WRITE" label="写入属性" /><el-option value="WAIT" label="等待反馈" /><el-option value="DELAY" label="延时" /></el-select></template></el-table-column>
              <el-table-column label="属性" min-width="180"><template #default="{ row }"><el-select v-if="row.kind !== 'DELAY'" v-model="row.propertyKey" filterable><el-option v-for="p in properties" :key="p.key" :value="p.key" :label="p.key" /></el-select></template></el-table-column>
              <el-table-column label="值 / 参数" min-width="230"><template #default="{ row }"><template v-if="row.kind !== 'DELAY'"><el-input v-model="row.inputKey" placeholder="可填动作参数键；留空使用固定值" /><ValueEditor v-if="!row.inputKey" v-model="row.value" :schema="properties.find((p) => p.key === row.propertyKey)?.schema" /></template></template></el-table-column>
              <el-table-column label="时间（毫秒）" width="175"><template #default="{ row }"><el-input-number v-if="row.kind === 'WAIT'" v-model="row.timeoutMillis" :min="100" :max="60000" /><el-input-number v-if="row.kind === 'DELAY'" v-model="row.delayMillis" :min="0" :max="60000" /></template></el-table-column>
              <el-table-column label="顺序" width="145"><template #default="{ $index }"><el-button link :disabled="$index === 0" @click="moveUp(action, $index)">上移</el-button><el-button link type="danger" @click="action.steps.splice($index, 1)">删除</el-button></template></el-table-column>
            </el-table>
            <el-button class="spaced" @click="action.steps.push({ kind: 'WRITE', value: null, timeoutMillis: 5000, delayMillis: 1000 })">添加步骤</el-button>
          </template>
          <el-button class="spaced" type="danger" plain @click="config.actions.splice(index, 1)">移除动作绑定</el-button>
        </el-form>
      </el-collapse-item>
    </el-collapse>
    <div class="heading"><strong>事件绑定</strong><el-select placeholder="添加模型事件" @change="addEvent"><el-option v-for="e in availableEvents" :key="e.key" :value="e.key" :label="`${e.title} (${e.key})`" /></el-select></div>
    <el-collapse>
      <el-collapse-item v-for="(event, index) in config.events" :key="event.key" :title="event.key" :name="event.key">
        <el-form label-width="100px">
          <el-form-item label="事件来源"><el-radio-group :model-value="event.subscription ? 'native' : 'condition'" @update:model-value="setEventMode(event, $event)"><el-radio value="condition">条件边沿</el-radio><el-radio value="native">原生事件</el-radio></el-radio-group></el-form-item>
          <template v-if="event.subscription">
            <el-form-item label="连接"><el-select v-model="event.connectionId"><el-option v-for="c in nativeConnections('EVENTS')" :key="c.id" :value="c.id!" :label="c.name" /></el-select></el-form-item>
            <el-form-item label="事件源地址"><el-input v-model="event.subscription.address" placeholder="i=2253" /></el-form-item>
            <el-form-item label="字段"><el-select v-model="event.subscription.fields" multiple allow-create filterable default-first-option placeholder="留空使用标准事件字段" /></el-form-item>
          </template>
          <template v-else-if="event.condition">
            <el-form-item label="观察属性"><el-select v-model="event.condition.propertyKey"><el-option v-for="p in properties" :key="p.key" :value="p.key" :label="p.key" /></el-select></el-form-item>
            <el-form-item label="比较条件"><el-select v-model="event.condition.operator"><el-option v-for="(label, key) in operators" :key="key" :value="key" :label="label" /></el-select></el-form-item>
            <el-form-item label="条件值"><ValueEditor v-model="event.condition.value" :schema="properties.find((p) => p.key === event.condition?.propertyKey)?.schema" /></el-form-item>
            <el-form-item label="检查周期"><el-input-number v-model="event.intervalMillis" :min="1000" :max="86400000" /> 毫秒</el-form-item>
            <p class="hint">仅在条件从不满足变为满足时产生事件；首次读取和断线恢复只建立基准。</p>
          </template>
          <el-button type="danger" plain @click="config.events.splice(index, 1)">移除事件绑定</el-button>
        </el-form>
      </el-collapse-item>
    </el-collapse>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { AssemblyContext } from './useAssembly'
import type { ActionBinding, EventBinding } from './types'
import ValueEditor from './ValueEditor.vue'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value!)
const properties = computed(() => props.context.affordances.value.filter((p) => p.kind === 'PROPERTY'))
const availableActions = computed(() => props.context.affordances.value.filter((a) => a.kind === 'ACTION' && !config.value.actions.some((b) => b.key === a.key)))
const availableEvents = computed(() => props.context.affordances.value.filter((a) => a.kind === 'EVENT' && !config.value.events.some((b) => b.key === a.key)))
const nativeConnections = (capability: string) => config.value.connections.filter((c) => props.context.drivers.value.find((d) => d.driverId === c.driverId)?.operations.includes(capability))
const operators = { EQUAL: '等于', NOT_EQUAL: '不等于', GREATER: '大于', GREATER_EQUAL: '大于等于', LESS: '小于', LESS_EQUAL: '小于等于' }
function addAction(key: string) { config.value.actions.push({ key, argumentKeys: [], steps: [] }) }
function setMode(action: ActionBinding, mode: unknown) { action.connectionId = undefined; action.objectAddress = mode === 'native' ? '' : undefined; action.methodAddress = mode === 'native' ? '' : undefined; action.steps = [] }
function moveUp(action: ActionBinding, index: number) { const [step] = action.steps.splice(index, 1); action.steps.splice(index - 1, 0, step) }
function addEvent(key: string) { config.value.events.push({ key, condition: { propertyKey: '', operator: 'EQUAL', value: true }, intervalMillis: 1000 }) }
function setEventMode(event: EventBinding, mode: unknown) { event.connectionId = undefined; event.subscription = mode === 'native' ? { address: 'i=2253', fields: [] } : undefined; event.condition = mode === 'condition' ? { propertyKey: '', operator: 'EQUAL', value: true } : undefined }
</script>
<style scoped>
.behaviors-panel { display: grid; gap: 20px; }.heading { display: flex; align-items: center; justify-content: space-between; }.heading .el-select { width: 330px; }.spaced { margin-top: 12px; }.hint { color: var(--el-text-color-secondary); }
</style>
