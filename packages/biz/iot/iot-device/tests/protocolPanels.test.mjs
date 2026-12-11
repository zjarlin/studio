import assert from 'node:assert/strict'
import test from 'node:test'
import {
  laidOutNames,
  panelOf,
  panelProtocolOf,
  renderPanel,
  scopedOptions
} from '../frontend/views/iot/assembly/connection/protocolPanels.ts'
import {
  isNumericOption,
  optionNumber,
  optionText,
  optionPlaceholder
} from '../frontend/views/iot/assembly/connection/parameterFields.ts'

/**
 * 连接表单「一种协议一块」的两条不变量。
 *
 * 1. **布局不能凭空造字段**：面板里写了一个参数名，但驱动契约没声明它时，这一格
 *    必须消失 —— 否则页面上会出现一个「填了也不生效」的输入框，用户会花半天
 *    怀疑设备，最后发现是界面在骗人。
 * 2. **契约里的参数一个都不能丢**：库里加了新参数、面板没来得及摆，它必须自动
 *    出现在「其他协议参数」里 —— 丢掉的症状是「这个参数在界面上根本配不了」，
 *    而现场只能改数据库。
 */

const option = (name, extra = {}) => ({
  name,
  type: 'INTEGER',
  required: false,
  secret: false,
  scope: 'protocol',
  ...extra
})

test('协议名归一：目录 driverId、大小写、下划线都收敛到库里的规范名', () => {
  assert.equal(panelProtocolOf('plc4x:modbus-tcp'), 'modbus-tcp')
  assert.equal(panelProtocolOf('MODBUS_TCP'), 'modbus-tcp')
  // `s7` / `siemens-s7` 都是合并前的旧写法：面板查表必须落到唯一的规范名。
  assert.equal(panelProtocolOf('s7'), 'siemens-s7-200smart')
  assert.equal(panelProtocolOf('plc4x:s7'), 'siemens-s7-200smart')
  assert.equal(panelProtocolOf('siemens-s7'), 'siemens-s7-200smart')
  assert.equal(panelOf('s7')?.rows.length, 2)
})

test('每种有专属表单的协议都能查到摆放；其它协议回落到通用表', () => {
  for (const code of [
    'modbus-tcp',
    'modbus-rtu-over-tcp',
    'siemens-s7-200smart',
    'melsec-mc-tcp',
    'melsec-mc-ascii-udp',
    'omron-fins-tcp',
    'omron-fins-udp',
    'ge-srtp'
  ]) {
    assert.ok(panelOf(code), `${code} 应该有自己的面板`)
  }
  // MQTT / OPC UA 没有专属摆放：它们走通用端点 + 参数表，而不是被硬塞进某个 PLC 面板。
  assert.equal(panelOf('mqtt'), undefined)
  assert.equal(panelOf('opcua'), undefined)
})

test('契约没声明的字段不渲染（布局不能创造字段）', () => {
  const panel = panelOf('siemens-s7-200smart')
  // 只给 rack，不给 slot / pdu-size：面板里摆过它们，但没有声明就得消失。
  const rows = renderPanel(panel, [option('rack')], false)
  const names = rows.flatMap((row) => row.options.map((item) => item.name))
  assert.deepEqual(names, ['rack'])
  const endpointRow = rows.find((row) => row.endpoint)
  assert.ok(endpointRow, '端点格子由布局提供，不依赖契约')
})

test('契约里有、布局没摆的参数收进「其他协议参数」，不丢', () => {
  const panel = panelOf('modbus-tcp')
  const rows = renderPanel(
    panel,
    [option('unit-id'), option('brand-new-knob'), option('another-knob')],
    false
  )
  const rest = rows.at(-1)
  // 标题存的是 i18n 词条键：摆放数据不带某一种语言的文案。
  assert.equal(rest.title, 'iotAssembly.otherProtocolParameters')
  assert.deepEqual(
    rest.options.map((item) => item.name),
    ['brand-new-knob', 'another-knob']
  )
})

test('S7 面板：机架/槽位在「目标」行，PDU 在「会话」行', () => {
  const rows = renderPanel(panelOf('siemens-s7'), [option('rack'), option('slot'), option('pdu-size')], false)
  const target = rows.find((row) => row.title === 'iotAssembly.panelTarget')
  assert.deepEqual(target.options.map((item) => item.name), ['rack', 'slot'])
  const session = rows.find((row) => row.title === 'iotAssembly.panelSession')
  assert.deepEqual(session.options.map((item) => item.name), ['pdu-size'])
})

test('串口格子只在真的是串口时出现，且串口上不再出现主机/端口', () => {
  const panel = panelOf('modbus-rtu')
  const withSerial = renderPanel(panel, [option('unit-id')], true)
  assert.ok(withSerial.some((row) => row.serial))
  // 串口地址没有 authority：留着主机/端口只会是两个填了不生效的空格子。
  assert.equal(withSerial.some((row) => row.endpoint), false)
  const withoutSerial = renderPanel(panel, [option('unit-id')], false)
  assert.equal(withoutSerial.some((row) => row.serial), false)
  assert.equal(withoutSerial.some((row) => row.endpoint), true)
})

test('作用域过滤：协议参数与传输参数分开取，传输标签不匹配的隐藏', () => {
  const options = [
    option('unit-id'),
    option('baud-rate', { scope: 'transport', transport: 'serial' }),
    option('connect-timeout-ms', { scope: 'transport' }),
    option('zero-based', { scope: 'common' })
  ]
  const protocol = scopedOptions(options, 'protocol', 'tcp')
  assert.deepEqual(protocol.map((item) => item.name), ['unit-id'])
  const transport = scopedOptions(options, 'transport', 'tcp')
  assert.deepEqual(transport.map((item) => item.name), ['connect-timeout-ms'])
})

test('十六进制参数：0xff 显示成 255，回写成 0xff（不是 255）', () => {
  /**
   * 这一条对着一个真实缺陷：三菱的 `pc-no` / `module-io` / `monitor-timer` 在库里
   * 是 `kind: "hex"`，`parsePlcUri()` 按十六进制解析。页面若按十进制回写 255，
   * 驱动收到的是 `parseInt("255", 16) === 597` —— 界面上写着 255，实际发出 597。
   *
   * 读的方向**不能也做宽容**：`pc-no=255` 是老界面写下的十进制文本，驱动按
   * `parseInt("255", 16)` 收到的是 597。界面显示 255 等于把生效值说小了一半，
   * 而这种谎话没有任何报错；显示 597 才会让人当场看出「这个数不对」并重填。
   */
  const hex = option('pc-no', { base: 16, defaultValue: '0xff' })
  assert.equal(optionNumber(hex, '0xff'), 255)
  assert.equal(optionNumber(hex, '255'), 597)
  assert.equal(optionText(hex, 255), '0xff')
  assert.equal(optionNumber(hex, undefined), undefined)
  // 十进制参数照旧：`slot=2` 不能被念成十六进制。
  const decimal = option('slot', { defaultValue: '2' })
  assert.equal(optionNumber(decimal, '2'), 2)
  assert.equal(optionText(decimal, 2), '2')
  assert.equal(optionNumber(hex, 'zz'), undefined)
})

test('占位提示按同一进制念（hex 字段的默认值由目录写成 0xff）', () => {
  assert.equal(optionPlaceholder(option('pc-no', { base: 16, defaultValue: '0xff' })), '0xff')
  assert.equal(optionPlaceholder(option('slot', { defaultValue: '2' })), '2')
  assert.equal(optionPlaceholder(option('x')), undefined)
})

test('hex 参数一定渲染成数字框，哪怕契约把类型写成 STRING', () => {
  assert.equal(isNumericOption(option('pc-no', { base: 16, type: 'STRING' })), true)
  assert.equal(isNumericOption(option('unit-id', { type: 'INTEGER' })), true)
  assert.equal(isNumericOption(option('remark', { type: 'STRING' })), false)
})

test('布局里摆过的名字就是去重清单（通用表据此排掉重复控件）', () => {
  const names = laidOutNames(panelOf('omron-fins'))
  assert.ok(names.includes('station'))
  assert.ok(names.includes('client-node'))
  assert.ok(names.includes('network-no'))
})
