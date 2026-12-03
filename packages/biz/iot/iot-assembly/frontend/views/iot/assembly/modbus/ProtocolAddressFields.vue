<template>
  <template v-if="model.kind === 'modbus'">
    <el-form-item label="存储区"><el-select v-model="model.area" @change="changeArea"><el-option v-for="area in modbusAreas" :key="area.value" :value="area.value" :label="area.label" :disabled="writable && !area.writable" /></el-select></el-form-item>
    <el-form-item label="地址基准"><el-segmented v-model="addressBase" :options="[{ label: '协议偏移（0 起）', value: 0 }, { label: '寄存器编号（1 起）', value: 1 }]" /></el-form-item>
    <!-- 上界来自库（`MODBUS_ADDRESS_LIMITS.maxOffset`）：地址空间是一整字，
         65534 与 65535 是写死在两个 `.vue` 里的旧副本，库放宽/收窄时它们不会跟。 -->
    <el-form-item :label="addressBase === 0 ? '协议偏移（0 起）' : '寄存器编号（1 起）'"><el-input-number
          :model-value="model.offset + addressBase" :min="addressBase" :max="MODBUS_ADDRESS_LIMITS.maxOffset - 1 + addressBase"
          :precision="0" :controls="false" @update:model-value="setOffset" /></el-form-item>
    <el-form-item label="寄存器取位">
      <el-switch v-model="model.bitPacked" :disabled="!registerArea" />
      <span class="bit-hint">{{ registerArea ? '一个寄存器打包多路数字量（DI 网关）' : '仅保持/输入寄存器支持取位' }}</span>
    </el-form-item>
    <el-form-item v-if="model.bitPacked" label="位号"><el-input-number v-model="model.bit" :min="0" :max="MAX_BIT" :precision="0" :controls="false" /></el-form-item>
    <template v-else>
      <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in modbusTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
      <el-form-item v-if="isTextType(model.dataType)" label="字符串长度"><el-input-number v-model="model.stringLength" :min="1" :max="250" :precision="0" :controls="false" /></el-form-item>
    </template>
    <el-form-item label="从站地址"><el-input-number v-model="model.unitId" :min="station.min" :max="station.max" :precision="0" :controls="false" :placeholder="`继承连接：${unitId}`" /></el-form-item>
    <!-- 占位提示与下拉选项**同源**（`byteOrderText`）：占位写原始记法 `BIG_ENDIAN`、
         选项写「大端」，读起来像两个不同的字段；而现场唯一会说出口的是后者。 -->
    <el-form-item label="字节序"><el-select v-model="model.byteOrder" clearable :placeholder="`继承连接：${byteOrderText(byteOrder)}`"><el-option v-for="order in byteOrders" :key="order" :value="order" :label="byteOrderText(order)" /></el-select></el-form-item>
    <!-- 展示与下拉同源：词条 → 库中文标题 → 原始记法，三级回落，不再自己拼字符串。 -->
    <el-descriptions :column="1" size="small" class="context"><el-descriptions-item label="实际从站">{{ model.unitId ?? unitId }}</el-descriptions-item><el-descriptions-item label="实际字节序">{{ byteOrderText(model.byteOrder || byteOrder) }}</el-descriptions-item></el-descriptions>
  </template>
  <template v-else-if="model.kind === 's7'">
    <el-form-item label="存储区"><el-select v-model="model.area"><el-option v-for="area in s7Areas" :key="area.value" :value="area.value" :label="area.label" /></el-select></el-form-item>
    <el-form-item v-if="model.area === 'DB'" label="DB 编号"><el-input-number v-model="model.block" :min="S7_ADDRESS_LIMITS.minBlock" :max="S7_ADDRESS_LIMITS.maxBlock" :precision="0" :controls="false" /></el-form-item>
    <el-form-item label="字节偏移"><el-input-number v-model="model.offset" :min="0" :max="S7_ADDRESS_LIMITS.maxOffset" :precision="0" :controls="false" /></el-form-item>
    <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in numericTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    <el-form-item v-if="model.dataType === 'BOOL'" label="位偏移"><el-input-number v-model="model.bit" :min="0" :max="7" :precision="0" :controls="false" /></el-form-item>
  </template>
  <template v-else-if="model.kind === 'plc-device'">
    <el-form-item label="设备/区域"><el-select v-model="model.area"><el-option v-for="area in plcDeviceAreas[model.family]" :key="area.value" :value="area.value" :label="area.label" /></el-select></el-form-item>
    <el-form-item :label="PLC_AREA_LIMITS[model.family].label">
      <el-input-number v-model="model.offset" :min="PLC_AREA_LIMITS[model.family].min" :max="PLC_AREA_LIMITS[model.family].max" :precision="0" :controls="false" />
    </el-form-item>
    <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in plcTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    <el-form-item v-if="model.family === 'omron' && model.dataType === 'BOOL'" label="位号"><el-input-number v-model="model.bit" :min="0" :max="MAX_BIT" :precision="0" :controls="false" /></el-form-item>
    <!-- 站号区间与连接表单同源：驱动声明里 `role: "station"` 的那一项。 -->
    <!-- 「继承连接」的提示值要读**这条连接**的值，不是写死的 0：用户在上面把三菱站号
         改成 5 再回到点位，提示里说「继承 0」会让他以为点位实际打给 0 号站。 -->
    <el-form-item v-if="model.family === 'melsec'" label="站号"><el-input-number v-model="model.station"
        :min="station.min" :max="station.max" :controls="false"
        :placeholder="inherited('station', '0')" /></el-form-item>
  </template>
  <template v-else-if="model.kind === 'mqtt'">
    <el-form-item label="主题"><el-input v-model="model.topic" placeholder="device/state" /></el-form-item>
    <el-form-item label="JSON Pointer"><el-input v-model="model.pointer" placeholder="/temperature，留空表示整个报文" /></el-form-item>
    <el-alert type="info" :closable="false" show-icon>
      <template #title>对象路径使用 RFC 6901，例如 <code>/values~1current</code> 对应字段 <code>values/current</code>。</template>
    </el-alert>
  </template>
  <template v-else>
    <el-form-item label="命名空间"><el-input-number v-model="model.namespace" :min="0" :max="65535" :precision="0" :controls="false" /></el-form-item>
    <el-form-item label="标识类型"><el-select v-model="model.identifierType"><el-option v-for="item in identifiers" :key="item.value" :value="item.value" :label="item.label" /></el-select></el-form-item>
    <el-form-item label="节点标识"><el-input v-model="model.identifier" /></el-form-item>
    <template v-if="connection.driverId !== 'opcua'">
      <el-form-item label="属性"><el-input v-model="model.attribute" placeholder="Value（13）" clearable /></el-form-item>
      <el-form-item label="数据类型"><el-select v-model="model.dataType" clearable placeholder="由服务端返回值确定"><el-option v-for="type in numericTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    </template>
  </template>
  <template v-if="model.kind === 'modbus' || model.kind === 's7' || model.kind === 'plc-device'">
    <el-form-item label="数组"><el-switch v-model="model.array" /></el-form-item>
    <el-form-item v-if="model.array" label="元素数量"><el-input-number v-model="model.count" :min="1" :max="MODBUS_ADDRESS_LIMITS.maxOffset" :precision="0" :controls="false" /></el-form-item>
  </template>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ConnectionConfiguration } from '../shared/types'
import type { ProtocolAddress } from './protocolAddress'
import { byteOrders, byteOrderLabel, modbusAreas, numericTypes, plcDeviceAreas, s7Areas, stringTypes } from './protocolAddress'
import { connectionOption } from '../connection/connectionParameters.ts'
import { useI18n } from 'vue-i18n'
import { MODBUS_ADDRESS_LIMITS, PLC_AREA_LIMITS, PLC_WORD_MAX_BIT, S7_ADDRESS_LIMITS, isModbusBitArea, plcAreaOf, plcDataTypeSpec, type PlcDeviceFamily } from '@zjarlin/plc4x-ts/shared'
import { stationRangeFor } from './stationRange.ts'

const { t } = useI18n()
const props = defineProps<{ connection: ConnectionConfiguration; writable: boolean }>()
const model = defineModel<ProtocolAddress>({ required: true })
const addressBase = ref(0)
/** 取位只对寄存器区有意义；线圈/离散输入本身就是位。 */
const registerArea = computed(() =>
  model.value.kind === 'modbus' && !isModbusBitArea(model.value.area)
)
/**
 * 连接上这一项**真的会生效**的值（缺省时用协议自己的默认值）。
 *
 * 读的是连接串原文（`connectionOption` 已处理别名）。写死一个常量会让两个界面互相
 * 矛盾：连接里填 5、点位提示说「继承 0」，用户只会以为平台在骗人。
 */
const connectionValueOf = (name: string, fallback: string) =>
  connectionOption(props.connection.connectionString, name) ?? fallback
const unitId = computed(() => connectionValueOf('unit-id', '1'))
const inherited = (name: string, fallback: string) => `继承连接：${connectionValueOf(name, fallback)}`
/**
 * 点位级站号区间与连接级**同一个来源**（库的 `modbusStationRange`）。
 *
 * 早先这里按 `protocolCode === 'modbus-tcp'` 二分：`modbus-udp`（MBAP 帧，0..255）
 * 被当成串口限到 247，`modbus-rtu-over-tcp` / `modbus-ascii-over-tcp`（串行帧）
 * 被当成 MBAP 放行到 255。判据是帧格式，不是传输。
 */
const station = computed(() => stationRangeFor(props.connection.protocolCode))
/** 寄存器内位号的上界：一个字 16 位，由库的 `PLC_WORD_MAX_BIT` 给（别处不再写 15）。 */
const MAX_BIT = PLC_WORD_MAX_BIT
const byteOrder = computed(() => connectionOption(props.connection.connectionString, 'byte-order') || 'BIG_ENDIAN')
/**
 * 「这个区能选哪些类型」只读库的分类（位设备 / 字设备 / 两者皆可）。
 *
 * 早先这里用本地的 `plcBitAreas` / `plcWordOnlyAreas` 各判一次，与后端的地址换算
 * 是两份判据：漏改一处就会出现「下拉里给选了 BOOL，保存时被后端拒」。
 */
const modbusTypes = computed(() =>
  model.value.kind === 'modbus' && isModbusBitArea(model.value.area)
    ? ['BOOL']
    : [...numericTypes, ...stringTypes]
)
const plcTypes = computed(() => {
  if (model.value.kind !== 'plc-device') return numericTypes
  // 三族里只有三菱把位/字严格分开；欧姆龙与 GE 的「字 + 位号」都按区表回答。
  const spec = plcDataTypeSpecOfArea(model.value.family, model.value.area)
  if (spec?.boolOnly === true) return ['BOOL']
  if (spec?.wordOnly === true) return numericTypes.filter((type) => type !== 'BOOL')
  return numericTypes
})

/** 区名先归一（欧姆龙别名 `DM` → `D`）再查分类。 */
function plcDataTypeSpecOfArea(family: PlcDeviceFamily, area: string) {
  return plcAreaOf(family, area)
}

/** 字符串类型按字符计长（`STRING`）；`WSTRING` 没有实现，下拉里不再出现。 */
function isTextType(dataType: string) {
  return plcDataTypeSpec(dataType)?.text === true
}

/**
 * 字节序显示文案：界面词条优先，缺词条时用库里的中文标题兜底。
 *
 * 取值域只有库那一份（`byteOrders` ← `PLC_DATA_FORMAT_NAMES`）；这里只决定「怎么念」。
 * 库新增一种记法时，界面先显示它的中文标题而不是空值或原始键 —— 不会出现
 * 「下拉里有一项、但看不出是什么」这种半迁移状态。
 */
function byteOrderText(order: string) {
  const key = `iotAssembly.connectionOptionChoices.${order}`
  const text = t(key)
  return text === key ? byteOrderLabel(order) : text
}

const identifiers = [{ value: 's', label: '字符串（s）' }, { value: 'i', label: '数字（i）' }, { value: 'g', label: 'GUID（g）' }, { value: 'b', label: '二进制（b）' }]
function setOffset(value: number | undefined) {
  if (value !== undefined && model.value.kind === 'modbus') {
    model.value.offset = value - addressBase.value
  }
}
function changeArea() {
  if (model.value.kind !== 'modbus') return
  if (isModbusBitArea(model.value.area)) {
    model.value.dataType = 'BOOL'
    // 线圈/离散输入本身就是位，取位写法在这里没有意义，显式关掉。
    model.value.bitPacked = false
    model.value.bit = undefined
  }
}
</script>
<style scoped>
.bit-hint {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.context { margin: 0 0 18px 120px; }
</style>
