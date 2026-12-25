<template>
    <template v-for="group in rendered" :key="group.scope">
        <UiFormItem :label="groupTitle(group.scope)">
            <div class="options-grid">
                <ParameterField v-for="option in group.options" :key="option.name" :option="option"
                    :driver-id="driver?.driverId" :raw="connectionOption(model, option.name) ?? undefined"
                    @change="set(option.name, $event)" />
            </div>
        </UiFormItem>
    </template>
</template>
<script setup lang="ts">
import { UiFormItem } from '@zjarlin/ui-overlay'
/**
 * 连接参数表：**按契约的分块渲染**，页面不再持有「谁显示在哪一块」的清单。
 *
 * 早先这里靠两张排除清单（`runtimeOptions` 与 `serialDefaults`）把通用表和专属表单
 * 去重，于是每加一块协议专属面板都要回来改清单；漏改的症状是同一个参数在两张表单里
 * 各有一个控件，改一处、另一处不生效，保存后以最后一次改动为准。
 *
 * 现在「哪一块」是驱动契约的 `scope`（协议自带 / 传输层 / 通用），由
 * `driver.connectionParameters` 的出处决定（见 `iot-driver` 的 `optionsOf()`）。
 * 页面只做一件事：把拿到的那一组参数摆成网格。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor, DriverOption, DriverOptionScope } from '../../../../../shared/assembly.ts'
import ParameterField from './ParameterField.vue'
import { connectionOption, connectionTransport, updateConnectionOption } from './connectionParameters.ts'
import { optionsOfScope } from './parameterFields.ts'

const props = defineProps<{
    driver?: DriverDescriptor
    /** 已被协议专属面板接管的参数名：它们由那块面板编辑，这里不再重复出现。 */
    exclude?: readonly string[]
}>()
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const scopes: readonly DriverOptionScope[] = ['protocol', 'transport', 'common']
/**
 * 各组里还剩哪些参数。
 *
 * 传输组只保留「这条连接真的用得上」的那几项：驱动声明了 TCP/UDP 双传输时，
 * 参数本身带 `transport` 标签，只在与当前地址的传输一致时出现。
 */
const rendered = computed(() => {
  const options = props.driver?.options ?? []
  const transport = currentTransport()
  return scopes
    .map((scope) => ({
      scope,
      options: optionsOfScope(options, scope).filter(
        (option) =>
          !props.exclude?.includes(option.name) &&
          (option.transport === undefined || option.transport === transport)
      )
    }))
    .filter((group) => group.options.length > 0)
})
function currentTransport(): string | undefined {
  // 传输判据只有 `connectionTransport()` 一份（它认规范式与存量式两种写法）；
  // 这里不重新拆串，避免第三份「这算不算串口」的判断。
  return connectionTransport(model.value) || props.driver?.defaultTransport
}
const groupTitles: Record<DriverOptionScope, string> = {
  protocol: 'iotAssembly.protocolParameters',
  transport: 'iotAssembly.transportParameters',
  common: 'iotAssembly.commonParameters'
}
const groupTitle = (scope: DriverOptionScope) => t(groupTitles[scope])
function set(key: string, value: string | undefined) {
  model.value = updateConnectionOption(model.value, key, value)
}
</script>
<style scoped>
/**
 * 与协议面板同一手法（`auto-fill`，见 `ProtocolParameterPanel.vue`）：
 * 「通用参数」常常只有两项（地址零基 / 字节序），`auto-fit` 会把它们拉成两个
 * 750px 的巨框，与上面那些窄格子不是一个表单。
 */
.options-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    gap: 12px 20px;
    width: 100%;
}
</style>
