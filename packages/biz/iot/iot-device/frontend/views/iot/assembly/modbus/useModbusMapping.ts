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
  fixedConnectionId: Ref<string | undefined> = ref(undefined)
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
      // 已绑定连接但还没映射过的新点位不拦保存：后端会按组件/本体的协议模板补齐
      // 缺失点位。只有已存在的映射被清空才算错误。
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
      if (!link || !row.address) return
      const readAddress =
        row.access !== 'write' ? renderProtocolAddress(row.address, link.driverId) : undefined
      const writeAddress =
        row.access !== 'read' ? renderProtocolAddress(row.address, link.driverId, true) : undefined
      const existing = binding(row.property.key)
      const next = {
        ...existing,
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
    validate,
    refreshProperty: (key: string) => {
      const property = properties.value.find((item) => item.key === key)
      if (property) drafts[key] = createDraft(property)
    },
    dirty: computed(() => rows.value.some((row) => row.edited && !!row.error))
  }
}
