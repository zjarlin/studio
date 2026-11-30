<template>
    <el-form-item v-if="options.length" :label="t('iotAssembly.connectionParameters')">
        <div class="options-grid">
            <div v-for="option in options" :key="option.name" class="option-field">
                <el-tooltip :content="optionDescription(option)" placement="top">
                    <label :for="`${id}-${option.name}`">{{ optionLabel(option.name) }}<span v-if="option.required"
                            class="required"> *</span></label>
                </el-tooltip>
                <el-switch v-if="option.type === 'BOOLEAN'" :id="`${id}-${option.name}`"
                    :model-value="value(option) === 'true'" @update:model-value="set(option.name, $event)" />
                <el-input-number v-else-if="integerTypes.includes(option.type)" :id="`${id}-${option.name}`"
                    :model-value="numericValue(option)"
                    :min="option.name === 'default-unit-identifier' ? (protocolCode === 'modbus-tcp' ? 0 : 1) : undefined"
                    :max="option.name === 'default-unit-identifier' ? (protocolCode === 'modbus-tcp' ? 255 : 247) : undefined"
                    :precision="0" :controls="false" :placeholder="option.defaultValue"
                    @update:model-value="set(option.name, $event)" />
                <el-select v-else-if="choicesFor(option.name)" :id="`${id}-${option.name}`" :model-value="value(option)"
                    clearable @update:model-value="set(option.name, $event)"><el-option
                        v-for="choice in choicesFor(option.name) ?? []" :key="choice" :label="choiceLabel(choice)"
                        :value="choice" /></el-select>
                <el-input v-else :id="`${id}-${option.name}`" :model-value="connectionOption(model, option.name) || ''"
                    :type="option.secret ? 'password' : 'text'" :show-password="option.secret"
                    :placeholder="option.defaultValue" clearable @update:model-value="set(option.name, $event)" />
                <el-upload v-if="isCertificateOption(option.name)" class="option-upload" :show-file-list="false"
                    :accept="certificateAccept[option.name]" :disabled="uploading[option.name]"
                    :http-request="certificateUploader(option.name)">
                    <el-button size="small" :loading="uploading[option.name]">{{ t('iotAssembly.uploadCertificate')
                        }}</el-button>
                </el-upload>
            </div>
        </div>
    </el-form-item>
</template>
<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElMessage } from 'element-plus'
import type { UploadRequestOptions } from 'element-plus/es/components/upload/src/upload'
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    IotAssemblyService,
    type CertificateUploadResult,
    type DriverDescriptor
} from '../../../../../shared/index.ts'
import { connectionOption, connectionTransport, isSerialConnection, serialDefaults, updateConnectionOption } from './connectionParameters.ts'

const props = defineProps<{ driver?: DriverDescriptor; protocolCode: string; exclude?: string[] }>()
// 证书上传要落到后端实例的文件系统：页面只声明「哪个槽位 + 这个文件」。
const assembly = useService(IotAssemblyService)
const model = defineModel<string>({ required: true })
const id = useId()
const { t, tm } = useI18n()
const integerTypes = ['INT', 'INTEGER', 'LONG', 'SHORT']
// 超时由运行时统一写入，串口常用字段由专属表单编辑，避免重复配置。
const runtimeOptions = new Set(['request-timeout-ms', 'tcp.connect-timeout-ms'])
const options = computed(() => {
    const transport = connectionTransport(model.value) || props.driver?.defaultTransport
    const hasSerialForm = ['modbus-rtu', 'modbus-ascii'].includes(props.protocolCode) && isSerialConnection(model.value)
    return props.driver?.options.filter((option) =>
        !runtimeOptions.has(option.name) &&
        !props.exclude?.includes(option.name) &&
        (!option.transport || option.transport === transport) &&
        !(hasSerialForm && option.name in serialDefaults)
    ) || []
})
// 驱动选项元数据来自 PLC4X，键名是连接 URL 参数；界面文案统一走 i18n，未知键才回退到原始键名。
const labels = computed(
    () => (tm('iotAssembly.connectionOptionLabels') ?? {}) as unknown as Record<string, string>
)
const descriptions = computed(
    () => (tm('iotAssembly.connectionOptionDescriptions') ?? {}) as unknown as Record<string, string>
)
const optionLabel = (name: string) => labels.value[name] || name
const optionDescription = (option: DriverDescriptor['options'][number]) =>
    descriptions.value[option.name] || option.description || optionLabel(option.name)
// 选项值可能含点号（如 3.1.1），按扁平键查表，避免被 i18n 当成嵌套路径。
const choiceLabels = computed(
    () => (tm('iotAssembly.connectionOptionChoices') ?? {}) as unknown as Record<string, string>
)
const choiceLabel = (choice: string) => choiceLabels.value[choice] || choice
const baseChoices: Record<string, string[]> = {
    'default-payload-byte-order': ['BIG_ENDIAN', 'LITTLE_ENDIAN', 'BIG_ENDIAN_BYTE_SWAP', 'LITTLE_ENDIAN_BYTE_SWAP'],
    'serial.flow-control': ['none', 'rts-cts', 'xon-xoff']
}
// 安全策略/模式只对原生 Milo 适配器（driverId=opcua）给下拉；PLC4X 的 opcua 驱动
// 接受的是另一套取值，同名参数不能混用同一份选项。
const opcuaChoices: Record<string, string[]> = {
    'security-policy': [
        'None', 'Basic128Rsa15', 'Basic256', 'Basic256Sha256',
        'Aes128_Sha256_RsaOaep', 'Aes256_Sha256_RsaPss'
    ],
    'security-mode': ['None', 'Sign', 'SignAndEncrypt']
}
const mqttChoices: Record<string, string[]> = {
    'protocol-version': ['3.1.1', '5.0']
}
const choicesFor = (name: string): string[] | undefined =>
    (props.driver?.driverId === 'opcua' ? opcuaChoices[name] : undefined) ??
    (props.driver?.driverId === 'mqtt' ? mqttChoices[name] : undefined) ??
    baseChoices[name]
// 原生 OPC UA 的两个证书参数既可以手填 cert://引用或服务端绝对路径，也可以由专用端点上传后回填。
// 通用 /infra/file/upload 匿名开放、返回访问 URL 而非本地路径，私钥不能走那条链路。
const certificateKinds: Record<string, string> = {
    'client-keystore': 'keystore',
    'trust-certificates': 'trust'
}
// node-opcua 的客户端凭证是 PEM 私钥 + 证书（不是 Milo 的 Java KeyStore），
// 所以两个槽位都收 PEM；客户端证书需在同一文件里含 CERTIFICATE 与 PRIVATE KEY 块。
const certificateAccept: Record<string, string> = {
    'client-keystore': '.pem,.crt,.cer',
    'trust-certificates': '.pem,.crt,.cer'
}
const isCertificateOption = (name: string) =>
    props.driver?.driverId === 'opcua' && name in certificateKinds
const uploading = ref<Record<string, boolean>>({})
async function uploadCertificate(name: string, options: UploadRequestOptions) {
    uploading.value[name] = true
    try {
        const response: CertificateUploadResult = await assembly.uploadCertificate({
            kind: certificateKinds[name],
            file: options.file
        })
        // 后端返回 cert://<文件名> 逻辑引用，连接串不记录任何实例的绝对路径；
        // path 只作为旧版本后端的兼容回退，正常部署不会用到。
        const location = response?.data?.reference ?? response?.reference ?? response?.data?.path ?? response?.path
        if (!location) throw new Error('missing certificate reference')
        set(name, location)
        ElMessage.success(t('iotAssembly.uploadCertificateSuccess'))
    } catch {
        // 后端的具体原因已由 HTTP 拦截器统一提示，这里只补一句动作失败的反馈。
        ElMessage.error(t('iotAssembly.uploadCertificateFailure'))
    } finally {
        uploading.value[name] = false
    }
}
const certificateUploader = (name: string) => (options: UploadRequestOptions) => uploadCertificate(name, options)
// 连接选项的形状由 `DriverDescriptor` 决定：取元素类型就够，不需要在页面里另立别名。
const value = (option: DriverDescriptor['options'][number]) =>
    connectionOption(model.value, option.name) ?? option.defaultValue
const numericValue = (option: DriverDescriptor['options'][number]) => {
    const text = value(option)
    return text === undefined || text === '' ? undefined : Number(text)
}
function set(key: string, value: string | number | boolean | undefined) {
    model.value = updateConnectionOption(model.value, key, value)
}
</script>
<style scoped>
.options-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
    gap: 12px 20px;
    width: 100%;
}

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

.el-input-number,
.el-select {
    width: 100%;
}

.required {
    color: var(--el-color-danger);
}
</style>
