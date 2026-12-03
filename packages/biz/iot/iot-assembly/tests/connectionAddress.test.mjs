import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changeTransport,
  connectionDraft,
  networkEndpoint,
  setNetworkEndpoint,
  validConnectionAddress
} from '../frontend/views/iot/assembly/connection/connectionEndpoint.ts'
import {
  connectionOption,
  isSerialConnection,
  serialPort,
  updateConnectionOption,
  updateSerialPort
} from '../frontend/views/iot/assembly/connection/connectionParameters.ts'
import { tunnelTargetError } from '../frontend/views/iot/assembly/connection/tunnelParameters.ts'

/**
 * 连接地址的两种写法（规范式 / 存量式）在界面上必须都能编辑。
 *
 * 这一层曾经只认 `协议:tcp://` 与 `协议:serial://`，于是库里的规范式示例
 * （`modbus-tcp://10.0.0.5:502`）在页面上**没有主机/端口输入框**，用户只能去
 * 「高级」里手写地址串。用例钉住的是「同一台设备的两种写法给出同一份表单」。
 */

const driver = (connectionExample, options = []) => ({
  code: 'x',
  name: 'x',
  driverId: 'x',
  operations: [],
  options,
  connectionExample
})

test('规范式与存量式都能拆出主机与端口', () => {
  const canonical = networkEndpoint('modbus-tcp://10.0.0.5:502?unit-id=1')
  const prefixed = networkEndpoint('modbus-tcp:tcp://10.0.0.5:502?unit-id=1')
  assert.deepEqual(canonical, {
    prefix: 'modbus-tcp://',
    host: '10.0.0.5',
    port: 502,
    path: '',
    query: '?unit-id=1'
  })
  assert.equal(prefixed.host, '10.0.0.5')
  assert.equal(prefixed.port, 502)
  // 前缀原样保留：改完主机不能把用户原有的写法改成另一种。
  assert.equal(prefixed.prefix, 'modbus-tcp:tcp://')
})

test('S7 的 cotp 前缀也算网络地址（不该被当成串口）', () => {
  assert.equal(networkEndpoint('s7:cotp://10.0.0.5:102')?.host, '10.0.0.5')
  assert.equal(networkEndpoint('siemens-s7://10.0.0.5:102')?.port, 102)
  assert.equal(isSerialConnection('s7:cotp://10.0.0.5:102'), false)
})

test('改主机/端口保留路径与查询参数', () => {
  assert.equal(
    setNetworkEndpoint('modbus-tcp://:502?unit-id=1&avoid-byte-counts=3', '192.0.2.20', 1502),
    'modbus-tcp://192.0.2.20:1502?unit-id=1&avoid-byte-counts=3'
  )
})

test('IPv6 主机补方括号，否则端口拆不出来', () => {
  assert.equal(setNetworkEndpoint('siemens-s7://:102', '::1', 102), 'siemens-s7://[::1]:102')
})

test('串口三种写法都识别，设备名收敛成 serialport 要的字符串', () => {
  assert.equal(isSerialConnection('modbus-rtu:serial:///dev/ttyUSB0'), true)
  assert.equal(isSerialConnection('modbus-rtu:///dev/ttyUSB0'), true)
  assert.equal(isSerialConnection('modbus-rtu://COM3'), true)
  assert.equal(serialPort('modbus-rtu:///dev/ttyUSB0'), '/dev/ttyUSB0')
  // Windows 设备名不能带前导斜杠：`/COM3` 是另一个路径，serialport 打不开。
  assert.equal(serialPort('modbus-rtu://COM3'), 'COM3')
  assert.equal(serialPort('modbus-rtu:///COM3'), 'COM3')
  // 草稿状态（只有斜杠）显示空串，输入框才能显示占位提示。
  assert.equal(serialPort('modbus-rtu://'), '')
})

test('写回设备名：绝对路径三斜杠、Windows 名两斜杠，查询参数不丢', () => {
  assert.equal(
    updateSerialPort('modbus-rtu:///dev/ttyUSB0?baud-rate=9600', '/dev/ttyS0'),
    'modbus-rtu:///dev/ttyS0?baud-rate=9600'
  )
  assert.equal(updateSerialPort('modbus-rtu://COM3', 'COM7'), 'modbus-rtu://COM7')
  // 用户粘进来一个带斜杠的 Unix 路径：不能落成 `modbus-rtu://dev/ttyUSB0`（那会被
  // 解析成 host=dev），必须补成三斜杠。
  assert.equal(updateSerialPort('modbus-rtu://COM3', '/dev/ttyUSB0'), 'modbus-rtu:///dev/ttyUSB0')
  // 存量式写法保持两段 scheme。
  assert.equal(
    updateSerialPort('modbus-rtu:serial:///dev/ttyUSB0', 'COM3'),
    'modbus-rtu:serial://COM3'
  )
  // 清空 = 回到「等用户填设备名」，不是留着上一台设备。
  assert.equal(updateSerialPort('modbus-rtu:///dev/ttyUSB0?baud-rate=9600', ''), 'modbus-rtu://?baud-rate=9600')
})

test('保存前校验：串口要设备名，网络要主机与合法端口', () => {
  for (const ok of [
    'modbus-tcp://10.0.0.5:502',
    'modbus-tcp:tcp://10.0.0.5',
    'siemens-s7://10.0.0.5:102',
    'modbus-rtu:///dev/ttyUSB0',
    'modbus-rtu://COM3'
  ]) {
    assert.equal(validConnectionAddress(ok), true, ok)
  }
  for (const bad of [
    '',
    'modbus-tcp://',
    'modbus-tcp://:502',
    'modbus-tcp://host name:502',
    'modbus-tcp://10.0.0.5:0',
    'modbus-tcp://10.0.0.5:70000',
    'modbus-rtu://',
    'modbus-rtu:///'
  ]) {
    assert.equal(validConnectionAddress(bad), false, bad)
  }
})

test('草稿：保留协议与默认参数，清掉示例主机与凭据', () => {
  assert.equal(
    connectionDraft(driver('modbus-tcp://127.0.0.1:502?unit-id=1')),
    'modbus-tcp://:502?unit-id=1'
  )
  assert.equal(
    connectionDraft(driver('siemens-s7://127.0.0.1:102?rack=0&slot=1')),
    'siemens-s7://:102?rack=0&slot=1'
  )
  // 串口示例的设备名是库自己的 `/dev/ttyUSB0`，不能带进草稿（用户的机器上没有它）。
  assert.equal(
    connectionDraft(driver('modbus-rtu:///dev/ttyUSB0?baud-rate=9600&unit-id=1')),
    'modbus-rtu://?baud-rate=9600&unit-id=1'
  )
  assert.equal(
    connectionDraft(
      driver('opcua:tcp://127.0.0.1:4840?username=u&password=p&security-policy=None')
    ),
    'opcua:tcp://:4840?security-policy=None'
  )
})

test('切传输：规范式不退回存量式，tcp↔udp 不清主机', () => {
  // 规范式地址里没有传输段：补一段会变成另一种写法，用户下次看日志对不上。
  assert.equal(changeTransport('modbus-tcp://10.0.0.5:502', 'udp'), 'modbus-tcp://10.0.0.5:502')
  // 存量式才改第二段。
  assert.equal(
    changeTransport('fins:tcp://10.0.0.5:9600?station=1', 'udp'),
    'fins:udp://10.0.0.5:9600?station=1'
  )
  // 串口 ↔ 网络跨界才清目标：网络地址不是设备名，串口路径也不是主机。
  assert.equal(changeTransport('modbus-tcp://10.0.0.5:502?unit-id=1', 'serial'), 'modbus-tcp://?unit-id=1')
  assert.equal(changeTransport('modbus-rtu:///dev/ttyUSB0', 'tcp'), 'modbus-rtu://')
})

test('SSH 隧道不接受串口目标（判据与连接表单同一份）', () => {
  // 只认 `:serial://` 时这两个会通过校验，然后后端在 `ssh.*` 上做端口转发时才失败。
  assert.equal(tunnelTargetError('modbus-rtu:///dev/ttyUSB0'), 'SSH 隧道只能转发 TCP 地址，串口请直连')
  assert.equal(tunnelTargetError('modbus-rtu://COM3'), 'SSH 隧道只能转发 TCP 地址，串口请直连')
  assert.equal(tunnelTargetError('modbus-tcp://10.0.0.5:502'), '')
})

test('参数读写统一到库里的规范名，存量写法只读不写', () => {
  const legacy =
    'modbus-rtu:serial:///dev/ttyUSB0?serial.baud-rate=19200&serial.parity=even&default-unit-identifier=7'
  // 读：按规范名与按存量名问，得到同一个值。
  assert.equal(connectionOption(legacy, 'baud-rate'), '19200')
  assert.equal(connectionOption(legacy, 'serial.baud-rate'), '19200')
  assert.equal(connectionOption(legacy, 'parity'), 'even')
  assert.equal(connectionOption(legacy, 'unit-id'), '7')
  assert.equal(connectionOption(legacy, 'default-unit-identifier'), '7')
  // **不**回落到默认值：默认值只有契约（`DriverOption.defaultValue`）一份，
  // 页面另存一份就会出现「库里改成 19200，界面还显示 9600」。
  assert.equal(connectionOption(legacy, 'stop-bits'), null)

  // 写：落规范名，并把同义的旧键删掉 —— 两个键并存时「哪个才算」只能靠猜。
  const written = updateConnectionOption(legacy, 'baud-rate', 9600)
  assert.equal(written.includes('serial.baud-rate'), false)
  assert.equal(connectionOption(written, 'baud-rate'), '9600')
  // 其它参数一个字不动。
  assert.equal(connectionOption(written, 'parity'), 'even')
  assert.equal(connectionOption(written, 'unit-id'), '7')
})

test('按存量名写也会落到规范名上（所有控件共用一条写路径）', () => {
  // 早先只有串口表单会删别名；从通用表或协议面板改同一个参数时，
  // `serial.baud-rate` 与 `baud-rate` 会同时留在串里。
  const written = updateConnectionOption(
    'modbus-rtu:///dev/ttyUSB0?serial.baud-rate=19200&unit-id=3',
    'serial.baud-rate',
    57600
  )
  assert.equal(connectionOption(written, 'baud-rate'), '57600')
  assert.deepEqual(
    written.slice(written.indexOf('?') + 1).split('&').sort(),
    ['baud-rate=57600', 'unit-id=3']
  )
})

test('`station` 不当成 Modbus 从站别名（三菱 / FINS 自己的规范名）', () => {
  // 收进别名表会让 MC 连接在「从站地址」框里冒出三菱站号。
  assert.equal(connectionOption('melsec-mc-tcp://10.0.0.5:6000?station=4', 'unit-id'), null)
  assert.equal(connectionOption('melsec-mc-tcp://10.0.0.5:6000?station=4', 'station'), '4')
})

test('网络端点拆分的边界：串口形状不产出主机，`/路径` 保留', () => {
  // 三斜杠 = 没有 authority：拆出来 host 为空，界面据此不显示主机输入框。
  assert.equal(networkEndpoint('modbus-rtu:///dev/ttyUSB0')?.host, '')
  assert.equal(networkEndpoint('modbus-rtu:///dev/ttyUSB0')?.path, '/dev/ttyUSB0')
  // 显式串口传输段：整个不认作网络地址。
  assert.equal(networkEndpoint('modbus-rtu:serial://COM3'), undefined)
  // 带路径的 TCP 地址（HTTP 类协议）必须原样保留路径，改动主机不能把它吃掉。
  assert.equal(
    setNetworkEndpoint('http-json:http://:8080/sensor?q=1', '192.0.2.9', 8080),
    'http-json:http://192.0.2.9:8080/sensor?q=1'
  )
})

test('fragment 当路径用的地址（CoAP / HTTP）也能编辑主机', () => {
  // `coap://h:5683/sensor#/value` 的 `#/value` 是资源路径的一部分，不是 URL fragment。
  // 不接住它，整条地址会被判成「不像网络地址」，主机框消失。
  assert.equal(networkEndpoint('coap://127.0.0.1:5683/sensor#/value')?.host, '127.0.0.1')
  assert.equal(
    setNetworkEndpoint('coap://:5683/sensor#/value', '192.0.2.9', 5683),
    'coap://192.0.2.9:5683/sensor#/value'
  )
})
