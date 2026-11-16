<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import request from '@scada-host/host/request.ts'
import { useI18n } from '@scada-host/host/i18n.ts'
import type { ScadaResource } from '@scada-host/workspace/desktop.ts'
import { assetQuery } from '@scada-symbols/graphics/asset-history/asset-navigation.ts'
import type {
  DrawingBinding,
  DrawingNode,
  DrawingShape
} from '@scada-kernel/graphics/scene.mjs'
import DrawingApiBinding from './DrawingApiBinding.vue'

const props = defineProps<{
  node: DrawingNode | DrawingShape
  editing: boolean
  update: (patch: { binding?: DrawingBinding }) => void
  variables: ScadaResource[]
  /** 是否展示「设备 + 点位」绑定；没有设备模型的宿主只保留变量绑定。 */
  deviceBinding?: boolean
  /** 可绑定的接口资产（接口库）；为空时不显示接口取值。`logic` 供取值面板提示变量表。 */
  apis?: { code: string; name: string; logic?: string }[]
  /** 当前租户标识；接口试读要用它取资产（隔离由请求头承担，这里只做透传）。 */
}>()
const emit = defineEmits<{ device: [id: string] }>()
const { t } = useI18n()
const route = useRoute()
const boundVariable = computed(() =>
  props.variables.find((variable) => variable.id === props.node.binding?.variableId)
)
const devices = ref<{ id: string | number; name: string }[]>([])
const deviceId = ref('')
const points = ref<{ key: string }[]>([])
const loading = ref(false)
const error = ref('')
let sequence = 0
let disposed = false

async function searchDevices(keyword = '') {
  try {
    const result = await request.get<{ list: { id: string | number; name: string }[] }>({
      url: '/iot/device/page',
      params: { pageNo: 1, pageSize: 50, deviceName: keyword || undefined }
    })
    if (!disposed) {
      devices.value = result.list
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

watch(
  [() => props.node.id, () => props.node.binding?.deviceId],
  ([nodeId, boundDeviceId], [previousNodeId]) => {
    if (nodeId !== previousNodeId || boundDeviceId) {
      deviceId.value = boundDeviceId ?? ''
    }
  },
  { immediate: true }
)
watch(
  deviceId,
  async (id) => {
    const current = ++sequence
    points.value = []
    error.value = ''
    if (!id) {
      return
    }
    loading.value = true
    try {
      const assembly = await request.get<{ configuration: { properties: { key: string }[] } }>({
        url: '/iot/device/assembly',
        params: { id }
      })
      if (current === sequence && !disposed) {
        points.value = assembly.configuration.properties
      }
    } catch (cause) {
      if (current === sequence) {
        error.value = cause instanceof Error ? cause.message : String(cause)
      }
    } finally {
      if (current === sequence) {
        loading.value = false
      }
    }
  },
  { immediate: true }
)

function chooseDevice(id: string) {
  deviceId.value = id
  props.update({ binding: undefined })
}

function bindVariable(variableId: string) {
  deviceId.value = ''
  // 绑定租户变量时默认继承位号的工程属性（单位、小数位），仍可在画面里覆盖。
  const variable = props.variables.find((item) => item.id === variableId)
  const engineering = variable?.content.engineering as
    | { unit?: string; decimals?: number }
    | undefined
  props.update({
    binding: variableId
      ? {
          variableId,
          unit: engineering?.unit ?? '',
          decimals: typeof engineering?.decimals === 'number' ? engineering.decimals : 2,
          maxAgeMillis: 30000,
          runningValue: '1',
          alarmValue: ''
        }
      : undefined
  })
}

function bind(key: string) {
  if (!key) {
    props.update({ binding: undefined })
    return
  }
  props.update({
    binding: {
      deviceId: deviceId.value,
      key,
      unit: '',
      decimals: 2,
      maxAgeMillis: 15000,
      runningValue: '1',
      alarmValue: ''
    }
  })
}

function change(patch: Partial<DrawingBinding>) {
  if (props.node.binding) {
    props.update({ binding: { ...props.node.binding, ...patch } })
  }
}
if (props.deviceBinding !== false) searchDevices()
onBeforeUnmount(() => {
  disposed = true
  sequence++
})
</script>

<template>
  <div class="point-binding">
    <h3>{{ t('scada.pointBinding') }}</h3>
    <ElSelect
      :teleported="false"
      :model-value="node.binding?.variableId ?? ''"
      :aria-label="t('scada.bindingVariable')"
      :placeholder="t('scada.bindingVariable')"
      :disabled="!editing"
      clearable
      filterable
      @change="bindVariable"
    >
      <ElOption
        v-for="variable in variables"
        :key="variable.id"
        :value="variable.id"
        :label="variable.name + ' · ' + variable.code"
      />
      <ElOption
        v-if="node.binding?.variableId && !variables.some((v) => v.id === node.binding?.variableId)"
        :value="node.binding.variableId"
        :label="node.binding.variableId + ' · ' + t('scada.pointUnavailable')"
      />
    </ElSelect>
    <RouterLink
      v-if="boundVariable"
      :to="{ query: assetQuery(route.query, boundVariable), hash: route.hash }"
      class="variable-link"
      >{{ t('scada.inspectBoundVariable') }} · {{ boundVariable.code }}</RouterLink
    >
    <ElSelect
      :teleported="false"
      v-if="deviceBinding !== false"
      :model-value="deviceId"
      :aria-label="t('scada.bindingDevice')"
      :placeholder="t('scada.bindingDevice')"
      filterable
      remote
      :remote-method="searchDevices"
      :disabled="!editing"
      @change="chooseDevice"
    >
      <ElOption
        v-if="deviceId && !devices.some((d) => String(d.id) === deviceId)"
        :value="deviceId"
        :label="'#' + deviceId"
      />
      <ElOption
        v-for="device in devices"
        :key="String(device.id)"
        :value="String(device.id)"
        :label="device.name"
      />
    </ElSelect>
    <ElSelect
      :teleported="false"
      v-if="deviceBinding !== false"
      :model-value="node.binding?.key ?? ''"
      :aria-label="t('scada.bindingPoint')"
      :placeholder="t('scada.bindingPoint')"
      clearable
      filterable
      :loading="loading"
      :disabled="!editing || !deviceId || loading"
      @change="bind"
    >
      <ElOption
        v-if="node.binding && !points.some((p) => p.key === node.binding?.key)"
        :value="node.binding.key"
        :label="node.binding.key + ' · ' + t('scada.pointUnavailable')"
        disabled
      />
      <ElOption v-for="point in points" :key="point.key" :value="point.key" :label="point.key" />
    </ElSelect>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="deviceId && !loading && !points.length">{{ t('scada.noConfiguredPoints') }}</p>
    <DrawingApiBinding
      v-if="apis && apis.length"
      :apis="apis"
      :binding="node.binding"
      :editing="editing"
      @update="(binding) => props.update({ binding })"
    />
    <p v-else-if="apis" class="api-empty">{{ t('scada.bindingApiEmpty') }}</p>
    <template v-if="node.binding">
      <label
        >{{ t('scada.bindingUnit')
        }}<input
          :value="node.binding.unit"
          :disabled="!editing"
          maxlength="24"
          @change="change({ unit: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >{{ t('scada.bindingDecimals')
        }}<input
          type="number"
          min="0"
          max="6"
          :value="node.binding.decimals"
          :disabled="!editing"
          @change="change({ decimals: Number(($event.target as HTMLInputElement).value) })"
      /></label>
      <label
        >{{ t('scada.bindingRunning')
        }}<input
          :value="node.binding.runningValue"
          :disabled="!editing"
          maxlength="80"
          @change="change({ runningValue: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >{{ t('scada.bindingAlarm')
        }}<input
          :value="node.binding.alarmValue"
          :disabled="!editing"
          maxlength="80"
          @change="change({ alarmValue: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >{{ t('scada.bindingFreshness')
        }}<input
          type="number"
          min="1000"
          max="3600000"
          :value="node.binding.maxAgeMillis"
          :disabled="!editing"
          @change="change({ maxAgeMillis: Number(($event.target as HTMLInputElement).value) })"
      /></label>
      <button
        v-if="node.binding.deviceId"
        type="button"
        @click="emit('device', node.binding.deviceId)"
        >{{ t('scada.inspectBoundDevice') }}</button
      >
    </template>
  </div>
</template>

<style scoped>
.point-binding {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid #ffffff22;
}
h3 {
  margin: 0;
  font-size: 13px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
input,
button {
  padding: 6px;
  border: 1px solid #ffffff22;
  border-radius: 4px;
  background: #142334;
  color: #dce8f3;
}
p {
  color: #fbbf24;
  font-size: 12px;
  margin: 0;
}
.variable-link {
  color: #7dd3fc;
  font-size: 12px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.variable-link:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
