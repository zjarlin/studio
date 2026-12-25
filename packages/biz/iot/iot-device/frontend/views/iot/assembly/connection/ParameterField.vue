<template>
    <div class="option-field">
        <UiTooltip :content="description" placement="top">
            <label :for="id">{{ label }}<span v-if="option.required" class="required"> *</span></label>
        </UiTooltip>
        <!-- 布尔：开关。未填写时显示契约里的 `defaultValue`，不能一律显示「关」——
             连上没填 `zero-based`，实际生效的是 default 的 true，开关却画成关，
             看起来像「地址按手册一基解析」，与驱动行为相反。 -->
        <UiSwitch v-if="option.type === 'BOOLEAN'" :id="id" :model-value="boolValue"
            @update:model-value="emit('change', String($event))" />
        <!-- 有 `enums` 的有限取值集合走下拉：数字框会放过建链后被拒的值。
             未选时占位提示写默认值：空下拉 + 「请选择」会让人以为必须在这里选一次，
             而其实留空就是用驱动的默认字节序。 -->
        <UiSelect v-else-if="choices" :id="id" :model-value="raw" clearable :placeholder="choicePlaceholder"
            @update:model-value="emit('change', $event ?? undefined)">
            <UiOption v-for="choice in choices" :key="choice" :label="choiceLabel(choice)" :value="choice" />
        </UiSelect>
        <!-- 数值：进制由契约的 `base` 决定（三菱的 PC 号是十六进制），
             按十进制显示 0xff 会让用户看到的值与驱动收到的值不是一个数。
             十六进制提示必须**长在这个分支里**（用 `<template v-else-if>` 包住），
             不能作为平级的 `<small v-if>`：那会把 v-if / v-else 链从中间断开，
             于是数值参数同时渲染出数字框与下面的文本框（机架号、槽位号各出现两个控件）。 -->
        <template v-else-if="isNumericOption(option)">
            <UiInputNumber :id="id" :model-value="number" :min="option.min" :max="option.max"
                :precision="0" :controls="false" :placeholder="placeholder"
                @update:model-value="emit('change', optionText(option, $event))" />
            <!-- 十六进制参数（三菱 PC 号 / 模块 I/O 号 / 监视定时器）：数字框只能填十进制，
                 旁边把这台设备手册里的写法念出来，省得现场自己换算。 -->
            <small v-if="option.base === 16 && number !== undefined" class="hex-hint">
                {{ `0x${number.toString(16)}` }}
            </small>
        </template>
        <UiInput v-else :id="id" :model-value="raw ?? ''" :type="option.secret ? 'password' : 'text'"
            :show-password="option.secret" :placeholder="option.defaultValue" clearable
            @update:model-value="emit('change', $event === '' ? undefined : $event)" />
        <UiUpload v-if="certificateKind" class="option-upload" :show-file-list="false" accept=".pem,.crt,.cer"
            :disabled="uploading" :http-request="upload">
            <UiButton size="small" :loading="uploading">{{ t('iotAssembly.uploadCertificate') }}</UiButton>
        </UiUpload>
    </div>
</template>
<script setup lang="ts">
import { UiTooltip, UiSwitch, UiSelect, UiOption, UiInputNumber, UiInput, UiUpload, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 一条连接参数的控件。
 *
 * 控件类型、取值范围、枚举、默认值、进制**全部来自驱动契约**（`DriverOption`），
 * 本组件只决定「用哪个 Element 控件画出来」。协议词汇（`rack` 该叫机架号、
 * 三菱的 PC 号是十六进制）不在页面里定义第二份。
 */
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { dataFormatLabelOf } from '@zjarlin/plc4x-ts/shared'
import type { UploadRequestOptions } from '@zjarlin/ui-overlay'
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    IotAssemblyService,
    type CertificateUploadResult,
    type DriverOption
} from '../../../../../shared/assembly.ts'
import { isNumericOption, optionNumber, optionPlaceholder, optionText } from './parameterFields.ts'
const props = defineProps<{
    option: DriverOption
    /** 当前值（连接串里的原文）；缺省表示「用默认值」。 */
    raw: string | undefined
    /** 用来判定证书槽位：只有原生 OPC UA 的两个字段能上传。 */
    driverId?: string
}>()
const emit = defineEmits<{ change: [value: string | undefined] }>()
const id = useId()
const { t, tm } = useI18n()
// 证书上传要落到后端实例的文件系统：页面只声明「哪个槽位 + 这个文件」。
const assembly = useService(IotAssemblyService)
// 标题来源三级回落：i18n 词条 → 库声明的中文标题 → 原始键名。
const labels = computed(
    () => (tm('iotAssembly.connectionOptionLabels') ?? {}) as unknown as Record<string, string>
)
const descriptions = computed(
    () => (tm('iotAssembly.connectionOptionDescriptions') ?? {}) as unknown as Record<string, string>
)
const label = computed(() => labels.value[props.option.name] || props.option.title || props.option.name)
const description = computed(
    () => descriptions.value[props.option.name] || props.option.description || label.value
)
const choices = computed(() => {
    const enums = props.option.enums
    if (enums === undefined) return undefined
    // 存量连接里可能存着不在取值域里的写法（`byte-order=BIG_ENDIAN`）。补进下拉，
    // 否则控件显示成空、用户以为没配，随手选一个就把字节序静默改掉。
    const current = props.raw
    if (current === undefined || current === '' || enums.includes(current)) return enums
    return [...enums, current]
})
const number = computed(() => optionNumber(props.option, props.raw ?? props.option.defaultValue))
/** 开关的显示值：连接串里的原文优先，缺省回落到契约的 `defaultValue`（缺省按 false）。 */
const boolValue = computed(() => {
    const text = (props.raw ?? props.option.defaultValue ?? '').trim().toLowerCase()
    return text === 'true' || text === '1' || text === 'yes'
})
const placeholder = computed(() => optionPlaceholder(props.option))
// 枚举文案：界面词条 → 库中文标题（字节序 ABCD/BIG_ENDIAN 都认） → 原值。
const choiceLabels = computed(
    () => (tm('iotAssembly.connectionOptionChoices') ?? {}) as unknown as Record<string, string>
)
const choiceLabel = (choice: string) => choiceLabels.value[choice] || dataFormatLabelOf(choice) || choice
/**
 * 下拉的占位提示：默认值也要念成**用户能读的那句话**。
 *
 * 契约里的默认值是驱动收到的原值（`none` / `CDAB`），直接放进输入框会显示
 * 「none」「CDAB」这种现场没人这么说的东西 —— 与其说是提示，不如说是在暴露内部记法。
 * 这里复用下拉选项的同一套词条回落（i18n → 库中文标题 → 原值），
 * 于是占位提示与选中之后显示的文案逐字一致。
 */
const choicePlaceholder = computed(() => {
  const value = optionPlaceholder(props.option)
  return value === undefined ? undefined : choiceLabel(value)
})
// 原生 OPC UA 的两个证书参数既可以手填 cert://引用或服务端绝对路径，也可以由专用端点上传后回填。
const certificateKinds: Record<string, string> = {
    'client-keystore': 'keystore',
    'trust-certificates': 'trust'
}
const certificateKind = computed(() =>
    props.driverId === 'opcua' ? certificateKinds[props.option.name] : undefined
)
const uploading = ref(false)
async function upload(options: UploadRequestOptions) {
    const kind = certificateKind.value
    if (kind === undefined) return
    uploading.value = true
    try {
        const response: CertificateUploadResult = await assembly.uploadCertificate({ kind, file: options.file })
        // 后端返回 cert://<文件名> 逻辑引用，连接串不记录任何实例的绝对路径；
        // path 只作为旧版本后端的兼容回退，正常部署不会用到。
        const location = response?.data?.reference ?? response?.reference ?? response?.data?.path ?? response?.path
        if (!location) throw new Error('missing certificate reference')
        emit('change', location)
        useMessage().success(t('iotAssembly.uploadCertificateSuccess'))
    } catch {
        // 后端的具体原因已由 HTTP 拦截器统一提示，这里只补一句动作失败的反馈。
        useMessage().error(t('iotAssembly.uploadCertificateFailure'))
    } finally {
        uploading.value = false
    }
}
</script>
<style scoped>
.option-field {
    display: grid;
    gap: 4px;
    min-width: 0;
}
.option-field label {
    overflow-wrap: anywhere;
    line-height: 1.5;
}
.option-upload {
    margin-top: 2px;
}
.hex-hint {
    color: var(--el-text-color-secondary);
    font-family: var(--el-font-family-mono, ui-monospace, monospace);
    font-size: 12px;
}
.el-input-number,
.el-select {
    width: 100%;
}
.required {
    color: var(--el-color-danger);
}
</style>
