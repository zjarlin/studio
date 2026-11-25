<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts';
import { useService } from '@zjarlin/cordis-ext/frontend/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
    ScadaAssetService,
    type ResourcePreviewView,
    type ScadaResourceInput
} from '../../shared/index.ts';

const props = defineProps<{ resource: ScadaResourceInput; disabled?: boolean }>()
const { t } = useI18n()
const assetService = useService(ScadaAssetService)
const argumentsForm = ref<{ name: string; type: 'number' | 'string' | 'boolean'; value: string }[]>(
    []
)
const parameters = computed(() =>
    props.resource.kind === 'FUNCTION' ? (props.resource.content.params as string[]) : []
)
// 函数声明了参数类型契约时，试算参数默认按契约类型，减少手工切换出错。
const parameterTypes = computed<Record<string, string>>(() =>
    props.resource.kind === 'FUNCTION'
        ? ((props.resource.content.paramTypes as Record<string, string> | undefined) ?? {})
        : {}
)
const running = ref(false)
const error = ref('')
const result = ref<{ tenantRevision: string; evaluatedAt: number; result: ResourcePreviewView }>()
let generation = 0
let disposed = false

watch(
    parameters,
    (names) => {
        argumentsForm.value = names.map((name) => {
            const declared = (parameterTypes.value[name] ?? 'number') as 'number' | 'string' | 'boolean'
            const existing = argumentsForm.value.find((argument) => argument.name === name)
            // 参数类型由函数契约决定时不再允许随意切换，避免试算参数与定义不符。
            return existing && !parameterTypes.value[name]
                ? existing
                : {
                    name,
                    type: declared,
                    value: declared === 'boolean' ? 'false' : declared === 'number' ? '0' : ''
                }
        })
    },
    { immediate: true }
)
watch(
    () => JSON.stringify([props.resource, argumentsForm.value]),
    () => {
        generation++
        result.value = undefined
        error.value = ''
    }
)

async function evaluate() {
    if (running.value || props.disabled) return
    const current = ++generation
    running.value = true
    error.value = ''
    result.value = undefined
    try {
        const args = argumentsForm.value.map(({ type, value }) => {
            if (type === 'boolean') return value === 'true'
            if (type === 'string') return value
            if (!value.trim() || !Number.isFinite(Number(value)))
                throw new Error(t('scada.invalidPreviewArgument'))
            return Number(value)
        })
        const response = await assetService.preview(props.resource, args)
        if (!disposed && current === generation) result.value = response
    } catch (cause) {
        if (!disposed && current === generation) error.value = String((cause as Error).message ?? cause)
    } finally {
        running.value = false
    }
}

onBeforeUnmount(() => {
    disposed = true
    generation++
})
</script>

<template>
    <section class="resource-preview" :aria-label="t('scada.resourcePreview')" :aria-busy="running">
        <header>
            <h3>{{ t('scada.resourcePreview') }}</h3>
            <ElButton :loading="running" :disabled="disabled || !resource.code.trim() || !resource.name.trim()"
                @click="evaluate">{{ t('scada.runPreview') }}</ElButton>
        </header>
        <p class="preview-hint">{{ t('scada.resourcePreviewHint') }}</p>
        <div v-for="(argument, index) in argumentsForm" :key="index" class="preview-argument">
            <code>{{ argument.name }}</code>
            <ElSelect v-model="argument.type" :aria-label="t('scada.argumentType') + ' ' + argument.name"
                :disabled="running || disabled || Boolean(parameterTypes[argument.name])" @change="
                    argument.value =
                    argument.type === 'boolean' ? 'false' : argument.type === 'number' ? '0' : ''
                    ">
                <ElOption v-for="type in ['number', 'string', 'boolean']" :key="type" :value="type" :label="type" />
            </ElSelect>
            <ElSelect v-if="argument.type === 'boolean'" v-model="argument.value"
                :aria-label="t('scada.argumentValue') + ' ' + argument.name" :disabled="running || disabled">
                <ElOption label="true" value="true" />
                <ElOption label="false" value="false" />
            </ElSelect>
            <ElInput v-else v-model="argument.value" :aria-label="t('scada.argumentValue') + ' ' + argument.name"
                :type="argument.type === 'number' ? 'number' : 'text'" :maxlength="16384"
                :disabled="running || disabled" />
        </div>
        <ElAlert v-if="error" type="error" :closable="false" :title="error" />
        <template v-if="result">
            <ElAlert :type="result.result.quality === 'GOOD' ? 'success' : 'warning'" :closable="false"
                :title="String(result.result.value ?? '—') + ' · ' + result.result.quality"
                :description="result.result.message" />
            <p class="preview-hint">{{ t('scada.previewTenantRevision') }} {{ result.tenantRevision }} ·
                {{ new Date(result.evaluatedAt).toLocaleString() }}</p>
            <table v-if="result.result.inputs.length">
                <caption>{{ t('scada.previewInputs') }}</caption>
                <thead>
                    <tr>
                        <th>{{ t('scada.assetName') }}</th>
                        <th>{{ t('scada.value') }}</th>
                        <th>{{ t('scada.sampleQuality') }}</th>
                        <th>{{ t('scada.sampleMessage') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="input in result.result.inputs" :key="input.id">
                        <td>{{ input.name }} <code>{{ input.code }}</code></td>
                        <td>{{ input.value ?? '—' }}</td>
                        <td>{{ input.quality }}</td>
                        <td>{{ input.message ?? '—' }}</td>
                    </tr>
                </tbody>
            </table>
        </template>
    </section>
</template>

<style scoped>
.resource-preview {
    margin-top: 16px;
    padding: 12px;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
}

header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

h3 {
    margin: 0;
    font-size: 14px;
}

.preview-hint {
    margin: 8px 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.preview-argument {
    display: grid;
    grid-template-columns: minmax(70px, 1fr) 110px minmax(140px, 2fr);
    align-items: center;
    gap: 8px;
    margin: 8px 0;
}

table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 12px;
    font-size: 12px;
}

caption {
    text-align: left;
    margin-bottom: 8px;
    font-weight: 600;
}

th,
td {
    text-align: left;
    border-bottom: 1px solid var(--el-border-color-lighter);
    padding: 6px;
    overflow-wrap: anywhere;
}

td code {
    color: var(--el-text-color-secondary);
}

@media (max-width: 640px) {
    .preview-argument {
        grid-template-columns: 1fr 1fr;
    }

    .preview-argument>code {
        grid-column: 1 / -1;
    }
}
</style>
