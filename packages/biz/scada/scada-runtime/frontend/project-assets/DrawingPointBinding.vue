<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import type {
    DrawingBinding,
    DrawingNode,
    DrawingShape
} from '@scada-kernel/graphics/scene.mjs'
import { assetQuery } from '@scada-symbols/graphics/asset-history/asset-navigation.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElButton, ElInput, ElOption, ElSelect } from 'element-plus'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ScadaRuntimeService, type DeviceOptionView, type ScadaResource } from '../../shared/index.ts'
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
const runtimeService = useService(ScadaRuntimeService)
const route = useRoute()
const boundVariable = computed(() =>
    props.variables.find((variable) => variable.id === props.node.binding?.variableId)
)
const devices = ref<DeviceOptionView[]>([])
const deviceId = ref('')
const points = ref<{ key: string }[]>([])
const loading = ref(false)
const error = ref('')
let sequence = 0
let disposed = false

async function searchDevices(keyword = '') {
    try {
        const result = await runtimeService.devices(keyword)
        if (!disposed) {
            devices.value = result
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
            const properties = await runtimeService.devicePoints(id)
            if (current === sequence && !disposed) {
                points.value = properties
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


/**
 * 绑定字段的「提交语义」草稿。
 *
 * `el-input` 是受控组件：只给 `model-value` 不回写会被逐帧重置，出现「敲一个字就消失」；
 * 而这个面板的提交时机是**失焦/回车**（只有那时才 patch 绑定），不是每次按键 ——
 * 逐字写回会把撤销栈刷成一片。所以每个字段持有一份草稿，`change` 时提交。
 *
 * 用一张表而不是给每个字段各写一个 ref：字段名与 `DrawingBinding` 的键一一对应，
 * 加字段时只改这张表，不会漏。
 */
const fieldDraft = ref<Record<string, string>>({})
const FIELD_KEYS = ['unit', 'decimals', 'runningValue', 'alarmValue', 'maxAgeMillis'] as const
watch(
    () => props.node.binding,
    (binding) => {
        if (!binding) {
            fieldDraft.value = {}
            return
        }
        fieldDraft.value = Object.fromEntries(
            FIELD_KEYS.map((key) => [key, String(binding[key] ?? '')])
        ) as Record<string, string>
    },
    { immediate: true }
)

function commitField(key: (typeof FIELD_KEYS)[number], value: string) {
    fieldDraft.value = { ...fieldDraft.value, [key]: value }
    if (key === 'decimals' || key === 'maxAgeMillis') {
        const parsed = Number(value)
        // 空值/NaN 不写回：半截输入不该把绑定改成 0。
        if (!Number.isFinite(parsed)) return
        change({ [key]: parsed })
        return
    }
    change({ [key]: value })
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
        <ElSelect :teleported="false" :model-value="node.binding?.variableId ?? ''"
            :aria-label="t('scada.bindingVariable')" :placeholder="t('scada.bindingVariable')" :disabled="!editing"
            clearable filterable @change="bindVariable">
            <ElOption v-for="variable in variables" :key="variable.id" :value="variable.id"
                :label="variable.name + ' · ' + variable.code" />
            <ElOption v-if="node.binding?.variableId && !variables.some((v) => v.id === node.binding?.variableId)"
                :value="node.binding.variableId"
                :label="node.binding.variableId + ' · ' + t('scada.pointUnavailable')" />
        </ElSelect>
        <RouterLink v-if="boundVariable" :to="{ query: assetQuery(route.query, boundVariable), hash: route.hash }"
            class="variable-link">{{ t('scada.inspectBoundVariable') }} · {{ boundVariable.code }}</RouterLink>
        <ElSelect :teleported="false" v-if="deviceBinding !== false" :model-value="deviceId"
            :aria-label="t('scada.bindingDevice')" :placeholder="t('scada.bindingDevice')" filterable remote
            :remote-method="searchDevices" :disabled="!editing" @change="chooseDevice">
            <ElOption v-if="deviceId && !devices.some((d) => String(d.id) === deviceId)" :value="deviceId"
                :label="'#' + deviceId" />
            <ElOption v-for="device in devices" :key="String(device.id)" :value="String(device.id)"
                :label="device.name" />
        </ElSelect>
        <ElSelect :teleported="false" v-if="deviceBinding !== false" :model-value="node.binding?.key ?? ''"
            :aria-label="t('scada.bindingPoint')" :placeholder="t('scada.bindingPoint')" clearable filterable
            :loading="loading" :disabled="!editing || !deviceId || loading" @change="bind">
            <!-- 失效点位补一条候选项：`el-option` 的 value 不接受 undefined，这里先收敛成空串，
                 反正「没有值」时整条候选都被 v-if 拦掉，不会渲染一个空值项。 -->
            <ElOption v-if="node.binding?.key && !points.some((p) => p.key === node.binding?.key)"
                :value="node.binding.key" :label="node.binding.key + ' · ' + t('scada.pointUnavailable')"
                disabled />
            <ElOption v-for="point in points" :key="point.key" :value="point.key" :label="point.key" />
        </ElSelect>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else-if="deviceId && !loading && !points.length">{{ t('scada.noConfiguredPoints') }}</p>
        <DrawingApiBinding v-if="apis && apis.length" :apis="apis" :binding="node.binding" :editing="editing"
            @update="(binding) => props.update({ binding })" />
        <p v-else-if="apis" class="api-empty">{{ t('scada.bindingApiEmpty') }}</p>
        <template v-if="node.binding">
            <label>{{ t('scada.bindingUnit')
            }}<ElInput :model-value="fieldDraft.unit ?? ''" :disabled="!editing" maxlength="24"
                    :aria-label="t('scada.bindingUnit')"
                    @update:model-value="(value: string) => (fieldDraft = { ...fieldDraft, unit: value })"
                    @change="(value: string) => commitField('unit', value)" /></label>
            <label>{{ t('scada.bindingDecimals')
            }}<ElInput type="number" min="0" max="6" :model-value="fieldDraft.decimals ?? ''"
                    :disabled="!editing" :aria-label="t('scada.bindingDecimals')"
                    @update:model-value="(value: string) => (fieldDraft = { ...fieldDraft, decimals: value })"
                    @change="(value: string) => commitField('decimals', value)" /></label>
            <label>{{ t('scada.bindingRunning')
            }}<ElInput :model-value="fieldDraft.runningValue ?? ''" :disabled="!editing" maxlength="80"
                    :aria-label="t('scada.bindingRunning')"
                    @update:model-value="(value: string) => (fieldDraft = { ...fieldDraft, runningValue: value })"
                    @change="(value: string) => commitField('runningValue', value)" /></label>
            <label>{{ t('scada.bindingAlarm')
            }}<ElInput :model-value="fieldDraft.alarmValue ?? ''" :disabled="!editing" maxlength="80"
                    :aria-label="t('scada.bindingAlarm')"
                    @update:model-value="(value: string) => (fieldDraft = { ...fieldDraft, alarmValue: value })"
                    @change="(value: string) => commitField('alarmValue', value)" /></label>
            <label>{{ t('scada.bindingFreshness')
            }}<ElInput type="number" min="1000" max="3600000" :model-value="fieldDraft.maxAgeMillis ?? ''"
                    :disabled="!editing" :aria-label="t('scada.bindingFreshness')"
                    @update:model-value="(value: string) => (fieldDraft = { ...fieldDraft, maxAgeMillis: value })"
                    @change="(value: string) => commitField('maxAgeMillis', value)" /></label>
            <ElButton v-if="node.binding.deviceId" @click="emit('device', node.binding.deviceId)">{{
                t('scada.inspectBoundDevice') }}</ElButton>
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

/* 控件是 el-input / el-button：这里不给 input/button 写皮肤。
 * `.point-binding input` 这类「类 + 类型」选择器优先级高于 `.el-input__inner`，
 * 会把组件库的输入框整片盖回原生外观。 */
.point-binding > .el-select + .el-select {
    margin-top: 0;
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
