<template>
    <el-form-item v-if="options.length" :label="t('iotAssembly.connectionParameters')">
        <div class="options-grid">
            <div v-for="option in options" :key="option.name" class="option-field">
                <el-tooltip :content="optionDescription(option)" placement="top">
                    <label :for="`${id}-${option.name}`">{{ optionLabel(option) }}<span v-if="option.required"
                            class="required"> *</span></label>
                </el-tooltip>
                <el-switch v-if="option.type === 'BOOLEAN'" :id="`${id}-${option.name}`"
                    :model-value="value(option) === 'true'" @update:model-value="set(option.name, $event)" />
                <!-- 有 `enums` 的整数参数（MQTT 的 `qos` = 0/1/2）走下拉而不是数字框：
                     取值域是有限集合，数字框会放过 3、7 这类建链后被拒的值。 -->
                <el-input-number v-else-if="integerTypes.includes(option.type) && !option.enums"
                    :id="`${id}-${option.name}`" :model-value="numericValue(option)" :min="option.min"
                    :max="option.max" :precision="0" :controls="false" :placeholder="option.defaultValue"
                    @update:model-value="set(option.name, $event)" />
                <el-select v-else-if="choicesFor(option)" :id="`${id}-${option.name}`" :model-value="value(option)"
                    clearable @update:model-value="set(option.name, $event)"><el-option
                        v-for="choice in choicesOf(option)" :key="choice" :label="choiceLabel(choice)"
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
// `baud-rate` / `data-bits` / `stop-bits` / `parity` 由 `ModbusConnectionParameters` 编辑：
// 同一项出现在两张表单上，用户会以为改了一处没生效。
const runtimeOptions = new Set(['request-timeout-ms', 'tcp.connect-timeout-ms', 'connect-timeout-ms'])
const options = computed(() => {
    const transport = connectionTransport(model.value) || props.driver?.defaultTransport
    const hasSerialForm = ['modbus-rtu', 'modbus-ascii'].includes(props.protocolCode) && isSerialConnection(model.value)
    return props.driver?.options.filter((option) =>
        !runtimeOptions.has(option.name) &&
        !props.exclude?.includes(option.name) &&
        (!option.transport || option.transport === transport) &&
        // `serialDefaults` 的键就是串口专属表单负责的那几个（规范名），串口连接上不再重复显示。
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
// 标题来源三级回落：i18n 词条 → 库声明的中文标题（`title`） → 原始键名。
// 顺序不能反：现场用户认的是界面语言，库标题是给「新参数还没加词条」兜底的。
const optionLabel = (option: DriverDescriptor['options'][number]) =>
    labels.value[option.name] || option.title || option.name
const optionDescription = (option: DriverDescriptor['options'][number]) =>
    descriptions.value[option.name] || option.description || optionLabel(option)
// 选项值可能含点号（如 3.1.1），按扁平键查表，避免被 i18n 当成嵌套路径。
const choiceLabels = computed(
    () => (tm('iotAssembly.connectionOptionChoices') ?? {}) as unknown as Record<string, string>
)
const choiceLabel = (choice: string) => choiceLabels.value[choice] || choice
/**
 * 枚举取值域**只读契约**（`option.enums`），页面不再持有任何「参数名 → 取值」的本地表。
 *
 * 这条曾经是三类缺陷的来源，现在逐条关掉：
 *
 * 1. `byte-order` 的规范名就是它自己（`default-payload-byte-order` 只是别名），
 *    早先那张本地表的键名对不上、从来没被查过 —— 于是这个字段一直是**自由文本框**，
 *    而合法值只有 ABCD / BADC / CDAB / DCBA 四个。现在库的
 *    `CONNECTION_PARAMETERS.byte-order` 带 `values`，下拉由契约生成；
 * 2. `serial.flow-control` 在 `plc4x-ts` 里根本没有声明（串口参数只有
 *    `baud-rate` / `data-bits` / `stop-bits` / `parity`），那份表等于告诉用户
 *    「可以配流控」，而解析器会把它当未知参数拒掉；
 * 3. `opcua` / `mqtt` 的取值域原先写在页面里，与 `driver-catalog.ts` 手写的
 *    `options` 分居两处。现在那两条目录项自带 `enums`（`security-policy` /
 *    `security-mode` / `protocol-version` / `qos`），页面只负责渲染。
 *
 * 缺 `enums` 的参数（`host`、`username` 这类）仍然渲染成输入框，这是对的。
 */
const choicesFor = (option: DriverDescriptor['options'][number]): string[] | undefined =>
    option.enums
/**
 * 下拉的实际选项 = 契约取值域 + **当前值**（当它不在取值域里）。
 *
 * 为什么必须补当前值：存量连接里 `byte-order` 存的是 Kotlin 记法（`BIG_ENDIAN`），
 * 而库里声明的取值域是 ABCD 记法（`ABCD` / `CDAB` …）。两者都被 `parsePlcDataFormat()`
 * 接受，但下拉里没有 `BIG_ENDIAN` 这一项 —— 不补的话控件显示成空，用户以为没配，
 * 随手选一个就把原来的字节序**静默改掉**，而点位读数会随之全错一格。
 *
 * 显示文案缺失时 `choiceLabel()` 回落成原值，所以补进来的存量值直接显示成
 * `BIG_ENDIAN`：它确实不是界面语言，但它就是数据库里那一格。
 */
const choicesOf = (option: DriverDescriptor['options'][number]): string[] => {
    const choices = choicesFor(option)
    if (choices === undefined) return []
    const current = connectionOption(model.value, option.name)
    if (current === null || current === '' || choices.includes(current)) return choices
    return [...choices, current]
}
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
