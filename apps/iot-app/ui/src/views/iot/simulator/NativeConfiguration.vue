<template>
  <el-collapse><el-collapse-item :title="t('native')" name="native">
    <el-form label-position="top">
      <el-form-item :label="t('actions')"><el-input :model-value="JSON.stringify(configuration.actions, null, 2)" type="textarea" :rows="5" :disabled="running" @change="change('actions', $event)" placeholder='[{"identifier":"reset","objectAddress":"ns=2;s=Device","methodAddress":"ns=2;s=Reset","inputTypes":[],"outputValues":[],"updates":{"temperature":0}}]' /></el-form-item>
      <el-form-item :label="t('events')"><el-input :model-value="JSON.stringify(configuration.events, null, 2)" type="textarea" :rows="3" :disabled="running" @change="change('events', $event)" placeholder='[{"identifier":"alarm","sourceAddress":"i=2253"}]' /></el-form-item>
    </el-form>
    <template v-if="running"><el-form inline><el-form-item :label="t('method')"><el-input v-model="method" /></el-form-item><el-form-item :label="t('args')"><el-input v-model="args" /></el-form-item><el-button @click="invoke">{{ t('invoke') }}</el-button></el-form>
    <el-form inline><el-form-item :label="t('event')"><el-input v-model="event" /></el-form-item><el-form-item :label="t('fields')"><el-input v-model="fields" /></el-form-item><el-button @click="emit">{{ t('emit') }}</el-button></el-form><pre>{{ result }}</pre></template>
  </el-collapse-item></el-collapse>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { SimulatorConfiguration } from './types'
import { useSimulatorMessages } from './messages'
const props = defineProps<{ configuration: SimulatorConfiguration; running: boolean; execute: (path: string, input: unknown) => Promise<unknown> }>()
const changeConfig = defineEmits<{ change: [key: 'actions' | 'events', value: unknown[]] }>()
const { t } = useSimulatorMessages(), method = ref(''), args = ref('[]'), event = ref(''), fields = ref('{"Message":"模拟事件","Severity":100}'), result = ref('')
function change(key: 'actions' | 'events', text: string) { try { const value = JSON.parse(text); if (!Array.isArray(value)) throw new Error(); changeConfig('change', key, value) } catch { ElMessage.error(t('invalid')) } }
async function invoke() { try { result.value = JSON.stringify(await props.execute('/invoke', { identifier: method.value, arguments: JSON.parse(args.value) }), null, 2) } catch (e: any) { ElMessage.error(e.message) } }
async function emit() { try { result.value = JSON.stringify(await props.execute('/emit', { identifier: event.value, fields: JSON.parse(fields.value) }), null, 2) } catch (e: any) { ElMessage.error(e.message) } }
</script>
