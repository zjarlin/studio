import assert from 'node:assert/strict'
import test from 'node:test'
import {
  IOT_BROKERS,
  SOCKET_ROLES,
  buildJson,
  buildXml,
  decodeXmlValue,
  parseJson,
  parseXml,
  validateEndpoint
} from './iot-message.mjs'

// 白皮书 §5.5.3 物联接口：MQTT/RabbitMQ/ActiveMQ/Kafka 与 TCP/UDP 自定义报文，JSON/XML 报文。

test('协议目录覆盖 MQTT、RabbitMQ、ActiveMQ、Kafka', () => {
  assert.deepEqual(IOT_BROKERS.map((item) => item.code).sort(), ['ACTIVEMQ', 'KAFKA', 'MQTT', 'RABBITMQ'])
  assert.equal(IOT_BROKERS.find((item) => item.code === 'MQTT').defaultPort, 1883)
})

test('TCP/UDP 服务端与客户端角色齐全', () => {
  assert.deepEqual(
    SOCKET_ROLES.map((item) => item.code).sort(),
    ['TCP_CLIENT', 'TCP_SERVER', 'UDP_CLIENT', 'UDP_SERVER']
  )
})

test('validateEndpoint 规范消息协议端点与默认端口', () => {
  const mqtt = validateEndpoint({ protocol: 'mqtt', role: 'subscribe', host: 'broker', topic: 'iot/#' })
  assert.equal(mqtt.protocol, 'MQTT')
  assert.equal(mqtt.port, 1883)
  assert.equal(mqtt.tls, false)
  // TLS 默认端口
  assert.equal(validateEndpoint({ protocol: 'mqtt', role: 'publish', tls: true }).port, 8883)
  assert.equal(validateEndpoint({ protocol: 'kafka', role: 'produce' }).port, 9092)
})

test('validateEndpoint 校验端口与角色', () => {
  assert.throws(() => validateEndpoint({ protocol: 'mqtt', role: 'subscribe', port: 0 }), /端口不合法/)
  assert.throws(() => validateEndpoint({ protocol: 'mqtt', role: 'nope' }), /角色非法/)
  assert.throws(() => validateEndpoint({ protocol: 'nope', role: 'subscribe' }), /未知物联协议/)
  assert.throws(() => validateEndpoint({ protocol: '', role: 'subscribe' }), /缺少协议/)
})

test('validateEndpoint 规范 TCP/UDP 角色与传输方式', () => {
  const tcp = validateEndpoint({ protocol: 'tcp_server', role: 'server', port: 9000 })
  assert.equal(tcp.transport, 'TCP')
  assert.equal(tcp.role, 'server')
  const udp = validateEndpoint({ protocol: 'udp_client', role: 'client', port: 9001 })
  assert.equal(udp.transport, 'UDP')
  // 角色与协议不匹配时报错
  assert.throws(() => validateEndpoint({ protocol: 'tcp_server', role: 'client', port: 1 }), /角色应为 server/)
})

test('JSON 报文构建与解析往返', () => {
  const json = buildJson({ device: 'P101', value: 42, quality: 'OK' })
  assert.equal(json, '{"device":"P101","value":42,"quality":"OK"}')
  assert.deepEqual(parseJson(json), { device: 'P101', value: 42, quality: 'OK' })
})

test('JSON 解析非法报文报错而非静默返回空', () => {
  assert.throws(() => parseJson('{bad json}'), /JSON 报文无法解析/)
})

test('XML 报文构建含声明、转义与嵌套', () => {
  const xml = buildXml('device', { id: 'P101', name: '泵 <主>', tags: { a: '1' } })
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  assert.match(xml, /<name>泵 &lt;主&gt;<\/name>/)
  assert.match(xml, /<tags><a>1<\/a><\/tags>/)
})

test('XML 报文解析往返：嵌套对象', () => {
  const parsed = parseXml(buildXml('device', { id: 'P101', tags: { a: '1', b: '2' } }))
  assert.deepEqual(decodeXmlValue(parsed), { device: { id: 'P101', tags: { a: '1', b: '2' } } })
})

test('XML 重复子元素合并为数组', () => {
  const xml = buildXml('list', { item: ['a', 'b', 'c'] })
  assert.equal((decodeXmlValue(parseXml(xml)).list).item.length, 3)
  assert.deepEqual(decodeXmlValue(parseXml(xml)).list.item, ['a', 'b', 'c'])
})

test('XML 自闭合元素解析为 null', () => {
  const parsed = parseXml('<?xml version="1.0"?><device><empty/></device>')
  assert.equal(decodeXmlValue(parsed).device.empty, null)
})

test('XML 解析拒绝标签不匹配与残缺报文', () => {
  assert.throws(() => parseXml('<a><b></a>'), /标签不匹配/)
  assert.throws(() => parseXml('<a><b></b>'), /缺少结束标签/)
  assert.throws(() => parseXml(''), /XML 报文为空/)
})

test('XML 构建拒绝非法元素名', () => {
  assert.throws(() => buildXml('1bad', {}), /非法 XML 元素名/)
  assert.throws(() => buildXml('', {}), /根元素名缺失/)
})

test('综合场景：把设备遥测组织为 JSON 与 XML 两种报文并可回读', () => {
  const telemetry = { deviceKey: 'P101', points: { temp: '25.3', level: '80' }, ts: 1700000000000 }
  // JSON
  assert.deepEqual(parseJson(buildJson(telemetry)), telemetry)
  // XML（数值会被文本化，注意类型）
  const xmlTree = decodeXmlValue(parseXml(buildXml('telemetry', telemetry)))
  assert.equal(xmlTree.telemetry.points.temp, '25.3')
  // MQTT 端点校验通过
  assert.equal(validateEndpoint({ protocol: 'mqtt', role: 'publish', topic: 'iot/P101' }).topic, 'iot/P101')
})
