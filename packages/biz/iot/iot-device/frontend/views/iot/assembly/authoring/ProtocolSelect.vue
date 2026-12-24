<!--
  协议选择：**厂家目录 → 中文协议名**两级级联，只有末级（具体协议变体）可选。

  为什么改成级联而不是一张平铺下拉：同族的变体只差一个后缀
  （`modbus-rtu` 与 `modbus-rtu-over-tcp`、`melsec-mc-tcp` 与 `melsec-mc-udp`），
  平铺时选错档位的症状不是报错，而是「连不上 / 握手协商失败 / 读到错位数据」。
  分组表只有一份，在 `@zjarlin/plc4x-ts/shared` 的 `PLC_PROTOCOL_FAMILIES`；
  这里只把驱动目录投影成选项树（`protocolCascader.ts`），不复制族表。

  选中值仍是 `driverId`（`plc4x:siemens-s7-200smart` 这类），与原来下拉逐字一致：
  落库字段、`protocolCode` 派生、`driverId` 比对都不需要改。
-->
<template>
  <section ref="rootRef" class="protocol-select" :aria-label="label">
    <!--
      宽度必须落在外层 `div` 上：`ElCascader` 的根节点不吃父组件的 scoped 属性
      （它不继承 attrs），`.picker[data-v-…]` 永远匹配不到，结果是整行 1100px 宽 ——
      一个下拉占满弹窗，看起来像表单坏了。

      退化成只读输入的情形（存量装配里留着已经下线的协议，Kotlin 时期目录项）：
      这时不编一个假节点，而是把原值只读显示出来并说明「当前目录里没有它」——
      编出来的节点会让人以为这条连接用的是当前目录里的某一个，保存时又对不上。
    -->
    <div class="picker">
      <el-input
        v-if="unavailable"
        :model-value="modelValue"
        readonly
        :disabled="disabled"
        :aria-label="label"
      >
        <template #append>{{ t('iotSetup.protocolUnavailable') }}</template>
      </el-input>
      <el-cascader
        v-else
        ref="cascaderRef"
        :model-value="modelValue"
        :options="cascaderOptions"
        :props="cascaderProps"
        :placeholder="t('iotSetup.search')"
        :disabled="disabled"
        :separator="' / '"
        :show-all-levels="true"
        filterable
        :filter-method="filterMethod"
        @update:model-value="onChange"
        @visible-change="onVisibleChange"
      />
    </div>
    <p v-if="selected && showDetails" class="details">
      {{ t('iotSetup.addressExample') }}：{{ selected.addressExample || '—' }}
    </p>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ElCascader } from 'element-plus'
import type { CascaderOption, CascaderProps } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from '../shared/types'
import {
  protocolCascaderOptions,
  protocolCascaderPath,
  type ProtocolCascaderNode
} from './protocolCascader'

const props = withDefaults(
  defineProps<{
    drivers: DriverDescriptor[]
    /** 选中的 `driverId`；空表示未选。 */
    modelValue?: string
    disabled?: boolean
    /** 是否在下方显示所选协议的地址示例（连接表单不需要，它有自己的地址输入）。 */
    showDetails?: boolean
  }>(),
  { modelValue: '', disabled: false, showDetails: true }
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()

/** 无障碍名落在外层 `section` 上（`ElCascader` 不透传 `aria-label`）。 */
const label = computed(() => t('iotSetup.protocol'))
const rootRef = ref<HTMLElement>()
const cascaderRef = ref<{ togglePopperVisible?: (visible?: boolean) => void }>()

/**
 * 无障碍名字只能落在真正可聚焦的 `input` 上：`ElCascader` 不透传 `aria-label`，
 * 只挂在外层 `section` 上读屏会读到「组」而输入框仍然无名。与 ui-kit 的
 * `TreeCascader` 同一处置：渲染后把名字写进内部输入框，标签变化也跟着改。
 */
function syncAriaLabel() {
  const input = rootRef.value?.querySelector('input')
  if (!input) return
  input.setAttribute('aria-label', label.value)
}
watch(label, () => nextTick(syncAriaLabel), { immediate: true, flush: 'post' })
onMounted(() => nextTick(syncAriaLabel))

/**
 * 厂家目录标题按界面语言给：库里的 `label` 是英文兜底，中文界面用这里覆盖。
 * 键是族 id（`modbus` / `siemens` / …），族 id 由库的族表定义，不在页面另起名字。
 */
const familyLabels = computed<Record<string, string>>(() => ({
  modbus: t('iotSetup.familyModbus'),
  siemens: t('iotSetup.familySiemens'),
  melsec: t('iotSetup.familyMelsec'),
  omron: t('iotSetup.familyOmron'),
  ge: t('iotSetup.familyGe'),
  mewtocol: t('iotSetup.familyMewtocol'),
  bacnet: t('iotSetup.familyBacnet'),
  mtsics: t('iotSetup.familyMtsics'),
  ab: t('iotSetup.familyAb'),
  fanuc: t('iotSetup.familyFanuc'),
  dlt645: t('iotSetup.familyDlt645'),
  cjt188: t('iotSetup.familyCjt188')
}))

/**
 * 协议末级的显示名同样走界面语言：厂家目录只回答「谁家」，末级用中文说明
 * 「哪种协议、哪一档传输」，搜索时还会同时收进库里的英文系列文案。
 */
const protocolLabels = computed<Record<string, string>>(() => ({
  'modbus-tcp': t('iotSetup.protocolModbusTcp'),
  'modbus-udp': t('iotSetup.protocolModbusUdp'),
  'modbus-rtu': t('iotSetup.protocolModbusRtu'),
  'modbus-rtu-over-tcp': t('iotSetup.protocolModbusRtuOverTcp'),
  'modbus-ascii': t('iotSetup.protocolModbusAscii'),
  'modbus-ascii-over-tcp': t('iotSetup.protocolModbusAsciiOverTcp'),
  'siemens-s7-200smart': t('iotSetup.protocolSiemensS7'),
  'melsec-mc-tcp': t('iotSetup.protocolMelsecMcTcp'),
  'melsec-mc-udp': t('iotSetup.protocolMelsecMcUdp'),
  'melsec-mc-ascii-tcp': t('iotSetup.protocolMelsecMcAsciiTcp'),
  'melsec-mc-ascii-udp': t('iotSetup.protocolMelsecMcAsciiUdp'),
  'omron-fins-tcp': t('iotSetup.protocolOmronFinsTcp'),
  'omron-fins-udp': t('iotSetup.protocolOmronFinsUdp'),
  'ge-srtp': t('iotSetup.protocolGeSrtp'),
  mewtocol: t('iotSetup.protocolMewtocol'),
  bacnet: t('iotSetup.protocolBacnet'),
  mtsics: t('iotSetup.protocolMtsics'),
  'ab-eth': t('iotSetup.protocolAbEth'),
  fanuc: t('iotSetup.protocolFanuc'),
  dlt645: t('iotSetup.protocolDlt645'),
  'dlt645-over-tcp': t('iotSetup.protocolDlt645OverTcp'),
  cjt188: t('iotSetup.protocolCjt188'),
  'cjt188-over-tcp': t('iotSetup.protocolCjt188OverTcp')
}))

/**
 * 能力词的中文也进搜索文本：驱动声明里是 `READ` / `OBSERVE` 这类英文码，而现场
 * 资料与口语是「读取」「订阅」，不并进来时搜「订阅」会一条都命中不了。
 *
 * 这些词**只参与搜索**，不出现在候选行：选协议这一步只看「族 + 系列」。
 */
const operationLabels = computed<Record<string, string>>(() => ({
  READ: t('iotSetup.READ'),
  WRITE: t('iotSetup.WRITE'),
  INVOKE: t('iotSetup.INVOKE'),
  OBSERVE: t('iotSetup.OBSERVE'),
  EVENTS: t('iotSetup.EVENTS'),
  DISCOVER: t('iotSetup.DISCOVER')
}))

const options = computed<ProtocolCascaderNode[]>(() =>
  protocolCascaderOptions(props.drivers, {
    family: familyLabels.value,
    protocols: protocolLabels.value,
    other: t('iotSetup.otherProtocols'),
    operations: operationLabels.value
  })
)

/**
 * Element Plus 的 `CascaderOption` 是「带三个可选字段的宽松字典」，我们的选项是
 * 「value/label 必填的窄结构」——结构兼容但名义上不互相赋值（差一个索引签名）。
 * 转换只在这一处发生：投影函数继续返回强类型，页面不必给业务字段补索引签名。
 */
const cascaderOptions = computed(() => options.value as unknown as CascaderOption[])

/** 只有末级是协议：族节点只负责展开，`checkStrictly: false` 让父节点点不中。 */
const cascaderProps: CascaderProps = {
  value: 'value',
  label: 'label',
  children: 'children',
  emitPath: false,
  checkStrictly: false,
  expandTrigger: 'click'
}

/**
 * 存量装配里可能留着当前目录没有的协议（Kotlin 时期目录项）。
 *
 * 判据是「能不能在选项树里找到这条路径」，而不是「drivers 里有没有这个 driverId」：
 * 后者会让同样一条失效记录在两种目录（静态快照 / 运行期）下表现不一致。
 *
 * 目录还没到（`drivers` 为空）时**不算**失效：装配页是先渲染面板、再等目录的，
 * 照直判会让每条存量连接先闪一句「当前目录没有这个协议」，目录一到又消失 ——
 * 用户只会记住那条红字。
 */
const unavailable = computed(
  () =>
    props.drivers.length > 0 &&
    props.modelValue !== '' &&
    protocolCascaderPath(options.value, props.modelValue).length === 0
)
const selected = computed(() =>
  props.drivers.find((driver) => driver.driverId === props.modelValue)
)

/**
 * 搜索命中：族名、系列文案、协议名、驱动 id、传输、能力词。
 *
 * 不能用 Element Plus 的默认实现（`node.text.includes(keyword)`）：默认只比
 * 「Modbus / RTU」这种显示路径，用户按 `s7-200smart` 或 `plc4x:siemens-s7-200smart` 搜不到 ——
 * 而现场拿到的资料上写的往往就是协议名，不是我们起的中文系列名。
 */
function filterMethod(node: { data: unknown }, keyword: string): boolean {
  const text = keyword.trim().toLowerCase()
  if (text === '') return true
  // Element Plus 传进来的是它自己的级联节点，`data` 才是投影时写入的选项对象。
  // 按 `kind` 判定而不是给它的 Node 类型补一份本地声明：那份声明一旦与
  // 组件库版本漂移，过滤会静默变成「永远命中」。
  const data = node.data as ProtocolCascaderNode | undefined
  if (data === undefined) return false
  if (data.kind === 'family') return false
  return data.keywords.includes(text) || data.label.toLowerCase().includes(text)
}

/**
 * 打开面板时把输入框里已有的路径选中。
 *
 * `ElCascader` 单选模式下 `filterable` 的输入框同时充当回显：已有值时点开面板，
 * 光标落在「Modbus / TCP」末尾，直接键入搜 `rtu` 会拼成「Modbus / TCPrtu」，
 * 候选一条都没有 —— 用户看到的是「搜索坏了」，其实是没清空。全选之后键入即替换，
 * 与地址栏的行为一致；不选值时什么都不做。
 */
function onVisibleChange(visible: boolean) {
  if (!visible) return
  nextTick(() => {
    const input = rootRef.value?.querySelector('input')
    input?.select()
  })
}

/** 级联器回传的是末级 `value`；清空时回 `undefined`，统一收敛成空串。 */
function onChange(value: unknown) {
  const next = typeof value === 'string' ? value : ''
  if (next === '') {
    emit('update:modelValue', '')
    return
  }
  emit('update:modelValue', next)
  cascaderRef.value?.togglePopperVisible?.(false)
}
</script>
<style scoped>
.protocol-select {
  display: grid;
  gap: 6px;
}
.picker {
  width: min(100%, 420px);
}
/*
 * `ElCascader` 自己带 `display: inline-block`，不写这条时外层 div 是 420px、控件仍是
 * 200px 的默认宽 —— 看着像没生效，其实只是没传到控件上。
 */
.picker :deep(.el-cascader) {
  width: 100%;
}
.details {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
