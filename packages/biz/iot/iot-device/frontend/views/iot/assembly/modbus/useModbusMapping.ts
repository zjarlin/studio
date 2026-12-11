import { computed, reactive, ref, watch, type Ref } from 'vue'
import { isModbusBitArea, isModbusWritableArea } from '@zjarlin/plc4x-ts/shared'
import type { Affordance, ConnectionConfiguration, PropertyConfiguration } from '../shared/types'
import {
  defaultAddress,
  parseProtocolAddress,
  renderProtocolAddress,
  type ModbusAddress
} from './protocolAddress'

export type AccessMode = 'read' | 'write' | 'readwrite'
export interface MappingDraft {
  property: Affordance
  connectionId: string
  address?: ModbusAddress
  access: AccessMode
  error: string
  addressError?: string
  edited: boolean
}

export function useModbusMapping(
  properties: Ref<Affordance[]>,
  connections: Ref<ConnectionConfiguration[]>,
  bindings: Ref<PropertyConfiguration[]>,
  /** 实例已绑定唯一连接时，新草稿直接沿用，不再逐行选择。 */
  fixedConnectionId: Ref<string | undefined> = ref(undefined),
  /**
   * 点位 key → 交互实例节点 id。新建绑定必须带上它：后端唯一性校验
   * `compileAssemblyPlan()` 要求每条 properties 的 `id` 非空且互不重复，
   * 与 GenericPoints.createBinding() 从 `context.view.interactions` 取 id 同源。
   */
  interactionIdOf: (key: string) => string | undefined = () => undefined
) {
  const drafts = reactive<Record<string, MappingDraft>>({})
  const binding = (key: string) => bindings.value.find((item) => item.key === key)
  const connection = (row: MappingDraft) =>
    connections.value.find((item) => item.id === row.connectionId)
  function createDraft(property: Affordance): MappingDraft {
    const existing = binding(property.key)
    const link = connections.value.find((item) => item.id === existing?.connectionId)
    const text = existing?.readAddress || existing?.writeAddress
    const parsed =
      link && text ? parseProtocolAddress(link.protocolCode, link.driverId, text) : undefined
    // 不合并不同的读写地址；高级语法继续由原地址编辑器无损维护。
    const separate =
      existing?.readAddress &&
      existing.writeAddress &&
      existing.readAddress !== existing.writeAddress
    return {
      property,
      connectionId: existing?.connectionId || fixedConnectionId.value || '',
      address: !separate && parsed?.kind === 'modbus' ? parsed : undefined,
      access: existing?.writeAddress ? (existing.readAddress ? 'readwrite' : 'write') : 'read',
      error: '',
      edited: false
    }
  }

  /**
   * 还没有绑定时按需生成结构化地址草稿。
   *
   * 组件的职责止于物模型，点位地址只能在这里产生；但**不能**在渲染时自动生成：
   * 一个默认的 `holding-register:0` 看起来就是一条真地址，用户直接保存就会把它写进
   * 现场点位。所以由用户点「填写地址」触发，且只进内存，第一次改动某个单元格
   * （`commit()`）时才落成绑定。
   */
  function startDraft(row: MappingDraft) {
    if (row.address) return
    const link = connection(row)
    if (!link) return
    const address = defaultAddress(link.protocolCode, schemaTypeOf(row.property.schema))
    if (address?.kind !== 'modbus') return
    address.area = row.property.schema.type === 'boolean' ? 'discrete-input' : 'holding-register'
    address.dataType = row.property.schema.type === 'boolean' ? 'BOOL' : 'INT'
    row.address = address
    row.error = ''
    // 草稿已经是「有未保存修改」：此后每次改动都会 commit，未落绑定前保存会
    // 得到 properties:[]，必须在界面上可见，不能让用户以为地址已经生效。
    row.edited = true
  }

  /**
   * 物模型 JSON 类型 → 地址默认值用的 schema 串。
   *
   * `defaultAddress()` 认的是 `boolean` / `integer` / `string` 这类类型名
   * （协议地址编辑器也按同一形状传），附加信息（长度、位宽）由用户随后选。
   */
  function schemaTypeOf(schema: Record<string, unknown>): string | undefined {
    const type = schema.type
    return typeof type === 'string' ? type : undefined
  }

  watch(
    [properties, connections, bindings, fixedConnectionId],
    () => {
      for (const key of Object.keys(drafts)) delete drafts[key]
      for (const property of properties.value) drafts[property.key] = createDraft(property)
    },
    { immediate: true }
  )
  const rows = computed(() =>
    properties.value.map((property) => drafts[property.key]).filter(Boolean)
  )
  function validateRow(row: MappingDraft) {
    if (row.addressError) throw new Error(row.addressError)
    if (!row.connectionId) return
    const link = connection(row)
    if (!link) throw new Error('请选择连接')
    const point = binding(row.property.key)
    if (!row.address) {
      // 已绑定连接但还没映射过的点位不拦保存：装配保存后可以先存草稿，
      // 「至少一个可读点位」由启用采集那一步把关。只有已存在的映射被清空才算错误。
      if (!point) return
      if (!point.readAddress && !point.writeAddress) throw new Error('请填写寄存器地址')
      return
    }
    if (row.access !== 'read' && row.property.schema.readOnly) throw new Error('此物模型字段只读')
    if (row.access !== 'write' && row.property.schema.writeOnly) throw new Error('此物模型字段只写')
    if (row.access !== 'write') renderProtocolAddress(row.address, link.driverId)
    if (row.access !== 'read') renderProtocolAddress(row.address, link.driverId, true)
  }
  function commit(row: MappingDraft) {
    row.edited = true
    try {
      validateRow(row)
      const link = connection(row)
      if (!link) throw new Error('请先为当前实例绑定连接')
      if (!row.address) throw new Error('请填写寄存器地址')
      const readAddress =
        row.access !== 'write' ? renderProtocolAddress(row.address, link.driverId) : undefined
      const writeAddress =
        row.access !== 'read' ? renderProtocolAddress(row.address, link.driverId, true) : undefined
      const existing = binding(row.property.key)
      const next = {
        ...existing,
        // 新绑定补交互实例 id：与 GenericPoints.createBinding() 同源，
        // 否则保存期「属性实例标识不能为空或重复」会把整次保存回滚。
        id: existing?.id ?? interactionIdOf(row.property.key),
        key: row.property.key,
        connectionId: row.connectionId,
        readAddress,
        writeAddress,
        scale: existing?.scale ?? 1,
        offset: existing?.offset ?? 0,
        quadratic: existing?.quadratic ?? 0
      }
      if (existing) Object.assign(existing, next)
      else bindings.value.push(next)
      row.error = ''
      row.addressError = ''
    } catch (error) {
      row.error = error instanceof Error ? error.message : String(error)
    }
  }
  /**
   * 保存前兜底：把仍在内存里的地址草稿统一落成绑定。
   *
   * 逐字输入与失焦通常都会触发 commit，但「填了又离开」偶尔只改动了控件内部值、
   * 没有走到 change 事件；此时草稿有 address 却还没有 binding，保存就会得到
   * properties:[]。保存前无条件 flush 一次，确保用户看到的值真的能存下来。
   */
  function flushDrafts() {
    for (const row of rows.value) {
      if (row.address && !binding(row.property.key)) commit(row)
    }
  }
  function bind(row: MappingDraft, id: string) {
    row.connectionId = id
    if (!id) {
      const index = bindings.value.findIndex((item) => item.key === row.property.key)
      if (index >= 0) bindings.value.splice(index, 1)
      row.address = undefined
      row.addressError = ''
      row.error = ''
      row.edited = false
      return
    }
    const link = connection(row)!
    if (!row.address) {
      const address = defaultAddress(link.protocolCode) as ModbusAddress
      address.area = row.property.schema.type === 'boolean' ? 'discrete-input' : 'input-register'
      address.dataType = row.property.schema.type === 'boolean' ? 'BOOL' : 'INT'
      row.address = address
    }
    commit(row)
  }
  function changeArea(row: MappingDraft) {
    if (!row.address) return
    const bit = isModbusBitArea(row.address.area)
    row.address.dataType = bit
      ? 'BOOL'
      : row.address.dataType === 'BOOL'
        ? 'INT'
        : row.address.dataType
    if (bit) {
      row.address.bitPacked = false
      row.address.bit = undefined
    }
    // 只读区由库的 `writable` 判定，不在这里再列一遍区名。
    if (!isModbusWritableArea(row.address.area)) row.access = 'read'
    commit(row)
  }
  function validate() {
    for (const row of rows.value) {
      try {
        validateRow(row)
        if (!row.edited) row.error = ''
      } catch (error) {
        row.error = error instanceof Error ? error.message : String(error)
      }
    }
    return rows.value.every((row) => !row.error)
  }
  return {
    rows,
    binding,
    connection,
    bind,
    commit,
    changeArea,
    startDraft,
    flushDrafts,
    validate,
    refreshProperty: (key: string) => {
      const property = properties.value.find((item) => item.key === key)
      if (property) drafts[key] = createDraft(property)
    },
    dirty: computed(() => rows.value.some((row) => row.edited && !!row.error))
  }
}
