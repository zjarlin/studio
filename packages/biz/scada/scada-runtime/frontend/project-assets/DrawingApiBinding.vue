<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n'
import { ScadaProjectApiService } from '@scada-host/project-assets/api-polling'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { DrawingBinding } from '@scada-kernel/graphics/scene.mjs'
import { API_SCRIPT_MAX } from '@scada-kernel/graphics/scene.mjs'
import { ElButton, ElInput, ElOption, ElSelect } from 'element-plus'
import { ApiFieldProbe } from '@zjarlin/online-openapi-ui'
import { parseValuePath } from '@zjarlin/online-openapi-ui/api-value.mjs'
import { parse } from '@zjarlin/scada-evaluator/script.mjs'
import { computed, ref, watch } from 'vue'

// 接口取值配置：接口资产 + 取值方式（字段路径 / 取值脚本）+ 有效期。
//「试读选字段」由 ApiFieldProbe 承担（试读请求、变量 JSON、字段清单都在那里），
// 这里只负责把选中的路径写回绑定；绑定整体（单位、小数位、告警值）仍由容器渲染。
const projectApi = useService(ScadaProjectApiService)
const props = defineProps<{
    /** 接口摘要；`logic` 是资产里声明的调用逻辑源码，有它时取值路径读的是逻辑产出的变量表。 */
    apis: { code: string; name: string; logic?: string }[]
    binding?: DrawingBinding
    editing: boolean
}>()
const emit = defineEmits<{ update: [binding: DrawingBinding] }>()
const { t } = useI18n()

const api = computed(() => props.binding?.api)
const code = computed(() => api.value?.code ?? '')
const mode = computed<'path' | 'script'>(() => (api.value?.script ? 'script' : 'path'))
const path = computed(() => api.value?.path ?? '')
const script = computed(() => api.value?.script ?? '')
// 有调用逻辑时 data 是「逻辑产出的变量表」而不是原始响应体，默认路径随之改变：
// 逻辑返回标量时会归一成 `{ value }`，所以 `value` 才是那个场景下的正确默认值。
const hasLogic = computed(() => Boolean(props.apis.find((item) => item.code === code.value)?.logic))
// 旧绑定默认写的是 `data`；接口后来加了逻辑，这条路径就读不到东西了，提示一键改。
const staleLogicPath = computed(
    () => hasLogic.value && (path.value.trim() === '' || path.value.trim() === 'data')
)
const pathInvalid = computed(() => Boolean(path.value) && parseValuePath(path.value) === null)
/** 刚被拒的非法路径原文：不清空就等于「静默不改」，用户会以为写进去了。 */
const pathRejected = ref('')
/**
 * 路径输入框的草稿。el-input 是受控组件：只给 `model-value` 不回写会被逐帧重置；
 * 而「非法路径」又必须能退回已保存值（不能把半截非法文本留在框里），所以这里持有
 * 一份草稿，提交成功才让父组件回填，提交失败就把草稿拨回 `path`。
 */
const pathDraft = ref(path.value)
watch(path, (value) => { pathDraft.value = value })
// 至少一种取值方式：清空路径且没写脚本时给出提示，不让保存后变成「配了却不生效」。
const incomplete = computed(() => Boolean(api.value) && !path.value.trim() && !script.value.trim())

function patch(next: { path?: string; script?: string; maxAgeMillis?: number }) {
    if (!props.binding?.api) return
    emit('update', { ...props.binding, api: { ...props.binding.api, ...next } })
}

function chooseCode(value: string) {
    const current = props.binding
    if (!value) {
        emit('update', {
            unit: current?.unit ?? '',
            decimals: current?.decimals ?? 2,
            maxAgeMillis: current?.maxAgeMillis ?? 15000,
            runningValue: '',
            alarmValue: ''
        } as DrawingBinding)
        return
    }
    const asset = props.apis.find((item) => item.code === value)
    emit('update', {
        api: { code: value, path: asset?.logic ? 'value' : 'data', maxAgeMillis: 30000 },
        unit: current?.unit ?? '',
        decimals: current?.decimals ?? 2,
        maxAgeMillis: current?.maxAgeMillis ?? 15000,
        runningValue: '',
        alarmValue: ''
    })
}

function chooseMode(value: 'path' | 'script') {
    if (value === 'script') patch({ path: path.value || 'data' })
    else patch({ script: '' })
}

function changePath(value: string) {
    const text = value.trim()
    if (text && !parseValuePath(text)) {
        // 不落库，也不能把非法值留在框里：恢复成已保存的路径并说明原因。
        pathRejected.value = text
        pathDraft.value = path.value
        return
    }
    pathRejected.value = ''
    pathDraft.value = text
    patch({ path: text })
}

/** 试读里点中的字段直接写进取值路径；仍走同一条 patch，不旁路校验。 */
function pickField(value: string) {
    changePath(value)
}

// 语法用运行期同一份解释器校验：编辑器报的错就是保存后运行会遇到的错，不会两套规则。
const scriptError = ref('')
// 切换接口或绑定被外部替换后，旧的语法错误不再对应当前脚本，先清空再按新内容校验。
watch(code, () => {
    scriptError.value = ''
    pathRejected.value = ''
})
function changeScript(value: string) {
    scriptError.value = ''
    if (value.trim()) {
        try {
            parse(value)
        } catch (cause) {
            scriptError.value = cause instanceof Error ? cause.message : String(cause)
        }
    }
    patch({ script: value })
}
</script>

<template>
    <template v-if="apis.length">
        <label>
            {{ t('scada.bindingApi') }}
            <ElSelect :teleported="false" :model-value="code" :placeholder="t('scada.bindingApi')" clearable filterable
                :disabled="!editing" @change="chooseCode">
                <ElOption v-for="item in apis" :key="item.code" :value="item.code"
                    :label="item.name + ' · ' + item.code" />
            </ElSelect>
        </label>
        <template v-if="api">
            <label>
                {{ t('scada.bindingApiMode') }}
                <ElSelect :teleported="false" :model-value="mode" :disabled="!editing" @change="chooseMode">
                    <ElOption :label="t('scada.bindingApiModePath')" value="path" />
                    <ElOption :label="t('scada.bindingApiModeScript')" value="script" />
                </ElSelect>
            </label>
            <p v-if="hasLogic" class="api-logic-note" data-testid="api-logic-note">
                该接口配置了调用逻辑，取值路径读的是逻辑产出的变量表（如 <code>total</code>）。
                <ElButton v-if="staleLogicPath" size="small" :disabled="!editing" data-testid="api-logic-path-fix"
                    @click="changePath('value')">
                    改为 value
                </ElButton>
            </p>
            <template v-if="mode === 'path'">
                <label>
                    {{ t('scada.bindingApiPath') }}
                    <ElInput v-model="pathDraft" :disabled="!editing" maxlength="200"
                        placeholder="data.trend[0].value" :aria-label="t('scada.bindingApiPath')"
                        @change="(value: string) => changePath(value)" />
                    <small v-if="pathInvalid">{{ t('scada.bindingApiPathInvalid') }}</small>
                    <!-- 拒收要显式说一句并保留原路径：静默恢复会让人以为改成功了。 -->
                    <small v-else-if="pathRejected" data-testid="api-path-rejected">
                        {{ t('scada.bindingApiPathRejected', { path: pathRejected }) }}
                    </small>
                </label>
                <!-- 试读不放进 label：点字段按钮不该触发「聚焦路径输入框」的标签语义。 -->
                <ApiFieldProbe :code="code" :current-path="path"
                    :invoke="({ code: target, variables }) => projectApi.invokeProjectApi(target, variables)" @pick="pickField" />
            </template>
            <label v-else>
                {{ t('scada.bindingApiScript') }}
                <ElInput type="textarea" :model-value="script" :disabled="!editing" :maxlength="API_SCRIPT_MAX"
                    :rows="6" spellcheck="false" :aria-label="t('scada.bindingApiScript')"
                    placeholder="total = 0&#10;for i = 0 to Count(data.rows) - 1&#10;  total = total + data.rows[i].value&#10;next&#10;value = total"
                    @change="(value: string) => changeScript(value)" />
                <small>{{ t('scada.bindingApiScriptHint') }}</small>
            </label>
            <label>
                {{ t('scada.bindingApiFreshness') }}
                <ElInput type="number" min="1000" max="3600000" :model-value="String(api.maxAgeMillis)"
                    :disabled="!editing" :aria-label="t('scada.bindingApiFreshness')"
                    @change="(value: string) => patch({ maxAgeMillis: Number(value) })" />
            </label>
            <p v-if="scriptError" role="alert">{{ t('scada.bindingApiScriptFailed') }}：{{ scriptError }}</p>
            <p v-else-if="incomplete" role="alert">{{ t('scada.bindingApiPathOrScript') }}</p>
        </template>
    </template>
</template>

<style scoped>
.api-logic-note {
    margin: 0;
    padding: 6px 8px;
    border-radius: 4px;
    background: #1d3348;
    color: #9fb4c7;
    font-size: 11px;
    line-height: 1.6;
}

.api-logic-note button {
    margin-left: 6px;
    padding: 2px 8px;
    border: 1px solid #ffffff22;
    border-radius: 4px;
    background: #142334;
    color: #dce8f3;
    font: inherit;
    cursor: pointer;
}

label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
}

input,
textarea {
    padding: 6px;
    border: 1px solid #ffffff22;
    border-radius: 4px;
    background: #142334;
    color: #dce8f3;
    font-family: inherit;
}

textarea {
    resize: vertical;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
}

small {
    color: #9fb4c7;
    font-size: 11px;
    line-height: 1.5;
}

p {
    margin: 0;
    color: #fbbf24;
    font-size: 12px;
}
</style>
