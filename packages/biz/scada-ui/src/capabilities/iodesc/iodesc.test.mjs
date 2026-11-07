import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DATA_TYPES,
  LINK_TYPES,
  PARITIES,
  VALUE_TYPES,
  defineCustomPar,
  defineIoDesc,
  defineIoDescItem,
  defineLinkItem,
  normalizeEnumTables,
  summarizeIoDesc,
  toCnEnMap
} from './iodesc.mjs'

// 白皮书 §5.5.1：驱动描述模型（iodesc.xml）。字段名与取值对齐 RealSCADA 实测的 137 套驱动
// （见 /opt/realscada-target/refs/driver-framework-contract.md §3）。

test('链路/校验/数据类型枚举与实测一致', () => {
  assert.equal(LINK_TYPES.SERIAL, 1)
  assert.equal(LINK_TYPES.ETHERNET, 2)
  assert.equal(PARITIES.NONE, 0)
  assert.equal(PARITIES.ODD, 1)
  assert.equal(VALUE_TYPES.STRING, 0)
  assert.equal(VALUE_TYPES.FLOAT_PERCENT, 7)
  assert.equal(VALUE_TYPES.NONE, -1)
  assert.equal(DATA_TYPES.FLOAT, 5)
  assert.equal(DATA_TYPES.ITEM, 8)
  assert.equal(DATA_TYPES.DATETIME, 9)
})

test('建模驱动：SUBDIR/FACTORY/CAT 与设备型号', () => {
  const desc = defineIoDesc({ subdir: 'ModBus', factory: 'ModBus', cat: 'ModBus', items: [{ label: 'Modbus(TCP/IP)', init: { linkType: 2, netPort: 502 } }] })
  assert.equal(desc.subdir, 'ModBus')
  assert.equal(desc.factory, 'ModBus')
  assert.equal(desc.cat, 'ModBus')
  assert.equal(desc.items.length, 1)
  assert.equal(desc.items[0].init.netPort, 502)
  assert.throws(() => defineIoDesc({ factory: 'x', items: [{}] }), /缺少子目录/)
  assert.throws(() => defineIoDesc({ subdir: 'x', factory: 'y', items: [] }), /至少需要一个设备型号/)
})

test('设备型号 SUBTYPE 必须唯一', () => {
  assert.throws(() => defineIoDesc({ subdir: 'x', factory: 'y', items: [{ subtype: 0 }, { subtype: 0 }] }), /SUBTYPE 必须唯一/)
  const desc = defineIoDesc({ subdir: 'x', factory: 'y', items: [{ subtype: 0 }, { subtype: 2 }] })
  assert.equal(desc.items.length, 2)
})

test('链路参数默认值与取值范围校验', () => {
  const item = defineIoDescItem({ label: 'x', init: { linkType: 1 } })
  assert.equal(item.init.baud, 9600)
  assert.equal(item.init.parity, PARITIES.NONE)
  assert.equal(item.devbase.packLen, 1024)
  assert.equal(item.devbase.packFormat, 1)
  assert.equal(item.linkType, 1)
  assert.throws(() => defineIoDescItem({ init: { linkType: 9 } }), /未知 LINKTYPE/)
  assert.throws(() => defineIoDescItem({ init: { parity: 5 } }), /未知 PARITY/)
  assert.throws(() => defineIoDescItem({ devbase: { packLen: 0 } }), /必须为正数/)
})

test('自定义参数说明书字段：TYPE/MODE/CONDI', () => {
  const par = defineCustomPar({ name: 'PASSWORD', label: '密码', type: VALUE_TYPES.ENUM, mode: 3, condition: '<HAVEUSERNAMEAUTH limit="1" op="0"/>' })
  assert.equal(par.type, VALUE_TYPES.ENUM)
  assert.equal(par.mode, 3)
  assert.match(par.condition, /HAVEUSERNAMEAUTH/)
  assert.throws(() => defineCustomPar({}), /缺少名称/)
  assert.throws(() => defineCustomPar({ name: 'x', type: 99 }), /未知 参数 TYPE/)
})

test('点位类型定义：主键、数据类型与字段清单', () => {
  const point = defineLinkItem({
    id: 2,
    desc: 'HR保持寄存器',
    key: 'addr',
    dataType: DATA_TYPES.INT32,
    withBit: true,
    enumTable: 'HL',
    fields: [{ name: 'addr', label: '偏移地址', type: VALUE_TYPES.INTEGER }]
  })
  assert.equal(point.key, 'addr')
  assert.equal(point.dataType, 3)
  assert.equal(point.fields.length, 1)
  assert.equal(point.max, 100000)
  assert.throws(() => defineLinkItem({ dataType: 99 }), /未知 DATATYPE/)
})

test('命名枚举表归一化', () => {
  const tables = normalizeEnumTables({ IntOrder32: [{ id: 0, name: '1234' }, { id: 1, name: '3412' }] })
  assert.equal(tables.IntOrder32.length, 2)
  assert.equal(tables.IntOrder32[1].name, '3412')
  assert.throws(() => normalizeEnumTables({ Bad: 'x' }), /必须是数组/)
  assert.throws(() => normalizeEnumTables(null), /枚举表必须是对象/)
})

test('中英文键映射与摘要', () => {
  const desc = defineIoDesc({
    subdir: 'ModBus',
    factory: 'ModBus',
    cat: 'ModBus',
    items: [{ label: 'Modbus(TCP/IP)', init: { linkType: 2 }, linkItems: [{ id: 0, desc: '线圈', key: 'addr' }] }]
  })
  const map = toCnEnMap(desc)
  assert.equal(map['线圈'], 'addr')
  const summary = summarizeIoDesc(desc)
  assert.equal(summary.itemCount, 1)
  assert.deepEqual(summary.linkTypes, [2])
  assert.equal(summary.pointTypes, 1)
})
