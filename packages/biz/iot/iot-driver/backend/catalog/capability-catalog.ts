/**
 * `GET /iot/driver/capabilities` 的静态能力清单。
 *
 * Kotlin 侧这份数据由四个 IotCodecSpi 在启动时装载 classpath JSON 拼成：
 * S7DriverImpl / ModbusDriverImpl / SixinDriverImpl / XunraoDriverImpl，
 * 再按 (vendor, displayName) 排序（DriverCatalog.listCapabilities）。
 * 各 schema 都是纯静态资源、无 $ref、无运行时插值，这里逐字还原，
 * 字段名与 x-* 扩展保持原样供前端的 schema.ts / SchemaInput.vue 消费。
 *
 * 注意与 driver-catalog.ts 的 allDrivers() 区分：那份是设备协议 descriptor
 * （READ/WRITE/OBSERVE），本份是编解码能力（DECODE/ENCODE/HEALTH_CHECK）。
 */
import type { Capability, JsonSchema } from '../../shared/index.ts'
import { PLC_DATA_FORMAT_NAMES } from '@zjarlin/plc4x-ts/shared'

/** 平台字节序枚举的取值域（库是唯一来源：点位地址与连接参数都用这几个值）。 */
const BYTE_ORDER_ENUM: readonly string[] = PLC_DATA_FORMAT_NAMES.map((item) => item.name)

const S7_CONFIG_SCHEMA = {
  "type": "object",
  "required": [
    "host",
    "port",
    "rack",
    "slot"
  ],
  "properties": {
    "host": {
      "type": "string",
      "title": "主机地址",
      "description": "S7 PLC 的主机名或 IP",
      "x-group": "connection"
    },
    "port": {
      "type": "integer",
      "title": "端口",
      "description": "S7 通信端口",
      "x-group": "connection"
    },
    "rack": {
      "type": "integer",
      "title": "机架",
      "description": "S7 机架号",
      "x-group": "connection"
    },
    "slot": {
      "type": "integer",
      "title": "插槽",
      "description": "S7 CPU 插槽号",
      "x-group": "connection"
    }
  }
} as unknown as JsonSchema

const S7_BINDING_SCHEMA = {
  "type": "object",
  "x-mapping-modes": [
    "single",
    "device",
    "passthrough"
  ],
  "required": [
    "area",
    "byteOffset",
    "dataType"
  ],
  "x-sample": {
    "holding-register:1": 100
  },
  "properties": {
    "thingIdentifier": {
      "type": "string",
      "title": "物模型标识",
      "description": "单属性模式下放行哪个属性；按设备或整包透传模式下留空",
      "x-group": "mapping",
      "x-mode": [
        "single"
      ]
    },
    "sourceNodeKey": {
      "type": "string",
      "title": "来源设备键",
      "description": "按设备模式填要收的子设备键；整包透传模式下忽略",
      "x-group": "mapping",
      "x-mode": [
        "single",
        "device"
      ]
    },
    "area": {
      "type": "string",
      "title": "存储区",
      "description": "数据所在的 S7 存储区",
      "enum": [
        "DB",
        "I",
        "Q",
        "M"
      ],
      "x-group": "decode",
      "x-mode": [
        "single"
      ]
    },
    "dbNumber": {
      "type": "integer",
      "title": "DB 编号",
      "description": "数据块编号，仅 DB 存储区需要",
      "x-group": "decode",
      "x-mode": [
        "single"
      ]
    },
    "byteOffset": {
      "type": "integer",
      "title": "字节偏移",
      "description": "存储区内的字节偏移",
      "x-group": "decode",
      "x-mode": [
        "single"
      ]
    },
    "bitOffset": {
      "type": "integer",
      "title": "位偏移",
      "description": "字节内的位偏移，可按位取值",
      "x-group": "decode",
      "x-mode": [
        "single"
      ]
    },
    "dataType": {
      "type": "string",
      "title": "数据类型",
      "description": "点位值的数据类型",
      "x-group": "decode",
      "x-mode": [
        "single"
      ]
    }
  }
} as unknown as JsonSchema

const MODBUS_CONFIG_SCHEMA = {
  "type": "object",
  "required": [
    "host",
    "port",
    "unitId"
  ],
  "properties": {
    "host": {
      "type": "string",
      "title": "主机地址",
      "description": "Modbus TCP 服务端的主机名或 IP",
      "x-group": "connection"
    },
    "port": {
      "type": "integer",
      "title": "端口",
      "description": "Modbus TCP 服务端口",
      "x-group": "connection"
    },
    "unitId": {
      "type": "integer",
      "title": "从站地址",
      "description": "默认从站地址，点位绑定可覆盖",
      "x-group": "connection"
    },
    "identifierPrefix": {
      "type": "string",
      "title": "属性标识前缀",
      "description": "批量解码时拼接属性标识的默认前缀",
      "x-group": "decode"
    },
    "startAddress": {
      "type": "integer",
      "title": "起始偏移",
      "description": "批量解码的默认零基起始偏移",
      "x-group": "decode"
    }
  }
} as unknown as JsonSchema

const MODBUS_BINDING_SCHEMA = {
  "type": "object",
  "required": [
    "address",
    "functionCode",
    "dataType"
  ],
  "x-sample": "0000000000050103020064",
  "x-sample-encoding": "HEX",
  "properties": {
    "address": {
      "type": "integer",
      "title": "协议偏移（0 起）",
      "description": "该点位在 Modbus 报文中的零基偏移，优先于连接默认起点",
      "x-group": "decode"
    },
    "startAddress": {
      "type": "integer",
      "title": "起始偏移",
      "description": "同协议偏移；用于批量解码第一个寄存器的零基偏移，可继承连接默认值",
      "x-group": "decode"
    },
    "identifierPrefix": {
      "type": "string",
      "title": "属性标识前缀",
      "description": "解码事件属性标识前缀，可继承连接默认值",
      "x-group": "decode"
    },
    "unitId": {
      "type": "integer",
      "title": "从站地址",
      "description": "覆盖连接默认从站地址；区间由帧格式决定（MBAP 0..255 / RTU·ASCII 0..247，见 plc4x-ts 的 modbusStationRange）",
      "x-group": "decode"
    },
    "byteOrder": {
      "type": "string",
      "title": "字节序",
      "description": "多字节数据解析顺序",
      // 取值域来自 plc4x-ts：这份 schema 是 Kotlin 静态资源的逐字还原，
      // 但只有「字节序枚举」这一格允许由库生成 —— 否则库新增写法时这里会
      // 少一项，前端下拉显示成空、用户随手选一个就把字节序静默改掉。
      "enum": BYTE_ORDER_ENUM,
      "x-group": "decode"
    },
    "functionCode": {
      "type": "integer",
      "title": "功能码",
      "description": "读取或写入使用的 Modbus 功能码",
      "x-group": "decode"
    },
    "dataType": {
      "type": "string",
      "title": "数据类型",
      "description": "点位值的数据类型",
      "x-group": "decode"
    },
    "quantity": {
      "type": "integer",
      "title": "数量",
      "description": "一次读取的寄存器或线圈数量",
      "x-group": "decode"
    }
  }
} as unknown as JsonSchema

const SIXIN_CONFIG_SCHEMA = {
  "type": "object",
  "properties": {
    "subdevicesField": {
      "type": "string",
      "title": "子设备字段",
      "description": "报文中子设备对象所在的字段名",
      "x-group": "decode"
    },
    "dataField": {
      "type": "string",
      "title": "数据字段",
      "description": "每个子设备中数据对象所在的字段名",
      "x-group": "decode"
    },
    "timestampField": {
      "type": "string",
      "title": "时间字段",
      "description": "报文根对象中的时间字段名",
      "x-group": "decode"
    },
    "timestampPattern": {
      "type": "string",
      "title": "时间格式",
      "description": "Java 日期时间格式，例如 yyyy/MM/dd HH:mm:ss",
      "x-group": "decode"
    },
    "zoneOffsetHours": {
      "type": "integer",
      "title": "时区偏移（小时）",
      "description": "本地时间相对 UTC 的偏移",
      "x-group": "decode"
    },
    "identifierNumberPattern": {
      "type": "string",
      "title": "标识编号规则",
      "description": "正则捕获组提取属性标识中的编号",
      "x-group": "decode"
    },
    "nodeMappings": {
      "type": "array",
      "title": "子设备映射",
      "description": "编号区间到设备键的映射，可指定额外编号",
      "x-group": "decode",
      "items": {
        "type": "object",
        "properties": {
          "sourceNodeKey": {
            "type": "string",
            "title": "来源设备键"
          },
          "indexMin": {
            "type": "integer",
            "title": "起始编号"
          },
          "indexMax": {
            "type": "integer",
            "title": "结束编号"
          },
          "exactValues": {
            "type": "array",
            "title": "指定编号",
            "items": {
              "type": "integer"
            }
          }
        }
      }
    },
    "endpoint": {
      "type": "string",
      "title": "Broker / 服务地址",
      "description": "MQTT Broker 地址",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "subscribeTopics": {
      "type": "array",
      "title": "订阅主题",
      "description": "上报主题，支持 + 和 # 通配符",
      "items": {
        "type": "string"
      },
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "username": {
      "type": "string",
      "title": "用户名",
      "description": "Broker 用户名，可留空",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "password": {
      "type": "string",
      "title": "密码",
      "description": "Broker 密码，可留空",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "qos": {
      "type": "integer",
      "title": "QoS",
      "description": "订阅服务质量等级",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "commandTopicTemplate": {
      "type": "string",
      "title": "命令主题模板",
      "description": "支持 {gatewayDeviceKey} 占位符",
      "x-group": "command"
    },
    "commandDeviceField": {
      "type": "string",
      "title": "命令设备字段",
      "description": "命令载荷最外层设备字段名",
      "x-group": "command"
    },
    "commandDataField": {
      "type": "string",
      "title": "命令数据字段",
      "description": "设备对象内命令参数的字段名",
      "x-group": "command"
    },
    "commandQos": {
      "type": "integer",
      "title": "命令 QoS",
      "description": "命令发布的服务质量等级",
      "x-group": "command"
    }
  },
  "required": [
    "subdevicesField",
    "dataField",
    "timestampField",
    "timestampPattern",
    "identifierNumberPattern",
    "nodeMappings",
    "commandTopicTemplate",
    "commandDeviceField",
    "commandDataField"
  ]
} as unknown as JsonSchema

const SIXIN_BINDING_SCHEMA = {
  "type": "object",
  "x-mapping-modes": [
    "single",
    "device",
    "passthrough"
  ],
  "properties": {
    "thingIdentifier": {
      "type": "string",
      "title": "物模型标识",
      "description": "单属性模式下本映射对应的属性完整标识；按设备或整包透传模式下留空",
      "x-group": "mapping",
      "x-mode": [
        "single"
      ]
    },
    "sourceNodeKey": {
      "type": "string",
      "title": "来源设备键",
      "description": "按设备模式填要收的子设备键；单属性模式可留空；整包透传模式下忽略",
      "x-group": "mapping",
      "x-mode": [
        "single",
        "device"
      ]
    }
  },
  "required": [],
  "x-sample": {
    "ctime": "2026/01/01 00:00:00",
    "subdev": {
      "01": {
        "data": {
          "temperature01": 23.4
        }
      }
    }
  }
} as unknown as JsonSchema

const SIXIN_DEFAULT_CONFIG = {
  "subdevicesField": "subdev",
  "dataField": "data",
  "timestampField": "ctime",
  "timestampPattern": "yyyy/MM/dd HH:mm:ss",
  "zoneOffsetHours": 8,
  "identifierNumberPattern": "\\D*(\\d+)",
  "endpoint": "mqtt:tcp://127.0.0.1:1883",
  "subscribeTopics": [
    "/GW/user/get"
  ],
  "nodeMappings": [
    {
      "sourceNodeKey": "CXG6",
      "indexMin": 1,
      "indexMax": 35,
      "exactValues": [
        16385,
        16386,
        16387,
        16388,
        16389,
        16390,
        24577
      ]
    },
    {
      "sourceNodeKey": "JXG9",
      "indexMin": 36,
      "indexMax": 70,
      "exactValues": [
        16391,
        16392,
        16393,
        16394,
        16395,
        16396,
        24578
      ]
    },
    {
      "sourceNodeKey": "JXG12",
      "indexMin": 71,
      "indexMax": 105,
      "exactValues": [
        16397,
        16398,
        16399,
        16400,
        16401,
        16402,
        24579
      ]
    },
    {
      "sourceNodeKey": "CXG15",
      "indexMin": 106,
      "indexMax": 140,
      "exactValues": [
        16403,
        16404,
        16405,
        16406,
        16407,
        16408,
        24580
      ]
    },
    {
      "sourceNodeKey": "CXG16",
      "indexMin": 141,
      "indexMax": 175,
      "exactValues": [
        16409,
        16410,
        16411,
        16412,
        16413,
        16414,
        24581
      ]
    }
  ],
  "commandTopicTemplate": "/{gatewayDeviceKey}/user/cmd/set",
  "commandDeviceField": "KBS",
  "commandDataField": "data",
  "commandQos": 1
} as unknown as JsonSchema

const XUNRAO_CONFIG_SCHEMA = {
  "type": "object",
  "properties": {
    "devicesField": {
      "type": "string",
      "title": "设备列表字段",
      "description": "报文中设备数组所在的字段名",
      "x-group": "decode"
    },
    "timestampField": {
      "type": "string",
      "title": "时间字段",
      "description": "报文根对象中的时间字段名",
      "x-group": "decode"
    },
    "timestampUnit": {
      "type": "string",
      "title": "时间单位",
      "description": "时间字段数值的单位",
      "enum": [
        "SECONDS",
        "MILLIS"
      ],
      "x-group": "decode"
    },
    "sourceNodeField": {
      "type": "string",
      "title": "来源设备字段",
      "description": "设备对象中表示设备键的字段名",
      "x-group": "decode"
    },
    "dataField": {
      "type": "string",
      "title": "数据字段",
      "description": "设备对象中数据数组所在的字段名",
      "x-group": "decode"
    },
    "identifierField": {
      "type": "string",
      "title": "属性标识字段",
      "description": "数据项中属性标识的字段名",
      "x-group": "decode"
    },
    "valueField": {
      "type": "string",
      "title": "值字段",
      "description": "数据项中属性值的字段名",
      "x-group": "decode"
    },
    "decimalScale": {
      "type": "integer",
      "title": "小数位数",
      "description": "上报数值统一保留的小数位",
      "x-group": "decode"
    },
    "endpoint": {
      "type": "string",
      "title": "Broker / 服务地址",
      "description": "MQTT Broker 地址",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "subscribeTopics": {
      "type": "array",
      "title": "订阅主题",
      "description": "上报主题，支持 + 和 # 通配符",
      "items": {
        "type": "string"
      },
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "username": {
      "type": "string",
      "title": "用户名",
      "description": "Broker 用户名，可留空",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "password": {
      "type": "string",
      "title": "密码",
      "description": "Broker 密码，可留空",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "qos": {
      "type": "integer",
      "title": "QoS",
      "description": "订阅服务质量等级",
      "x-group": "connection",
      "x-transports": [
        "MQTT"
      ]
    },
    "commandTopicTemplate": {
      "type": "string",
      "title": "命令主题模板",
      "description": "支持 {gatewayDeviceKey} 占位符",
      "x-group": "command"
    },
    "commandRootField": {
      "type": "string",
      "title": "命令根字段",
      "description": "命令载荷最外层字段名",
      "x-group": "command"
    },
    "commandSourceNodeField": {
      "type": "string",
      "title": "命令来源字段",
      "description": "命令载荷中设备键的字段名",
      "x-group": "command"
    },
    "commandIdentifierField": {
      "type": "string",
      "title": "命令标识字段",
      "description": "命令载荷中属性标识的字段名",
      "x-group": "command"
    },
    "commandValueField": {
      "type": "string",
      "title": "命令值字段",
      "description": "命令载荷中属性值的字段名",
      "x-group": "command"
    },
    "commandQos": {
      "type": "integer",
      "title": "命令 QoS",
      "description": "命令发布的服务质量等级",
      "x-group": "command"
    }
  },
  "required": [
    "devicesField",
    "timestampField",
    "timestampUnit",
    "sourceNodeField",
    "dataField",
    "identifierField",
    "valueField",
    "decimalScale",
    "commandTopicTemplate",
    "commandRootField",
    "commandSourceNodeField",
    "commandIdentifierField",
    "commandValueField"
  ]
} as unknown as JsonSchema

const XUNRAO_BINDING_SCHEMA = {
  "type": "object",
  "x-mapping-modes": [
    "single",
    "device",
    "passthrough"
  ],
  "properties": {
    "thingIdentifier": {
      "type": "string",
      "title": "物模型标识",
      "description": "单属性模式下本映射对应的属性完整标识；按设备或整包透传模式下留空",
      "x-group": "mapping",
      "x-mode": [
        "single"
      ]
    },
    "sourceNodeKey": {
      "type": "string",
      "title": "来源设备键",
      "description": "按设备模式填要收的子设备键；单属性模式可留空；整包透传模式下忽略",
      "x-group": "mapping",
      "x-mode": [
        "single",
        "device"
      ]
    }
  },
  "required": [],
  "x-sample": {
    "ts": 1700000000,
    "devs": [
      {
        "dev": "Device01",
        "d": [
          {
            "m": "temperature",
            "v": 23.456
          }
        ]
      }
    ]
  }
} as unknown as JsonSchema

const XUNRAO_DEFAULT_CONFIG = {
  "devicesField": "devs",
  "timestampField": "ts",
  "timestampUnit": "SECONDS",
  "sourceNodeField": "dev",
  "dataField": "d",
  "identifierField": "m",
  "valueField": "v",
  "decimalScale": 3,
  "endpoint": "mqtt:tcp://127.0.0.1:1883",
  "subscribeTopics": [
    "/GW/user/get"
  ],
  "commandTopicTemplate": "/{gatewayDeviceKey}/user/cmd/set",
  "commandRootField": "data",
  "commandSourceNodeField": "dev",
  "commandIdentifierField": "m",
  "commandValueField": "v",
  "commandQos": 1
} as unknown as JsonSchema

const S7_DEFAULT_CONFIG = { host: '127.0.0.1', port: 102, rack: 0, slot: 1 }

const MODBUS_DEFAULT_CONFIG = { host: '127.0.0.1', port: 502, unitId: 1 }

/** Kotlin ThingModelIngestionRuntime.CONNECTION_SCHEMA（transport 枚举已展开）。 */
const GENERIC_CONNECTION_SCHEMA = {
  type: 'object',
  'x-schema-version': '1',
  required: ['transport'],
  properties: {
    transport: {
      type: 'string',
      title: '传输方式',
      description: '上报数据的传输方式',
      'x-group': 'connection',
      enum: ['MQTT', 'TCP', 'HTTP', 'POLLING', 'SIMULATOR', 'CUSTOM'],
    },
    endpoint: {
      type: 'string',
      title: 'Broker / 服务地址',
      description: 'MQTT 使用 mqtt:tcp://host:port，HTTP 使用基础地址',
      'x-group': 'connection',
      'x-transports': ['MQTT', 'HTTP'],
    },
    subscribeTopics: {
      type: 'array',
      title: '订阅主题',
      description: 'MQTT 上报主题，支持 + 和 # 通配符',
      items: { type: 'string' },
      'x-group': 'connection',
      'x-transports': ['MQTT'],
    },
    sourceNodeKey: {
      type: 'string',
      title: '来源设备键',
      description: '报文未包含来源键时使用的设备 deviceKey',
      'x-group': 'decode',
    },
    username: {
      type: 'string',
      title: '用户名',
      description: 'Broker 用户名，可留空',
      'x-group': 'connection',
      'x-transports': ['MQTT'],
    },
    password: {
      type: 'string',
      title: '密码',
      description: 'Broker 密码，可留空',
      'x-group': 'connection',
      'x-transports': ['MQTT'],
    },
    qos: {
      type: 'integer',
      title: 'QoS',
      description: '订阅服务质量等级',
      'x-group': 'connection',
      'x-transports': ['MQTT'],
    },
  },
} as unknown as JsonSchema

/** Kotlin ThingModelIngestionRuntime.BINDING_SCHEMA（通用 JSON 映射）。 */
const GENERIC_BINDING_SCHEMA = {
  type: 'object',
  'x-schema-version': '1',
  'x-mapping-modes': ['single', 'batch'],
  required: ['recordsPath', 'sourcePath', 'sourceIndex', 'valuePath', 'sourceNumberPattern'],
  'x-sample': {
    ts: '1700000000',
    records: [
      { source: 'Device01', value: 12.3 },
      { source: 'Device02', value: 45.6 },
    ],
  },
  'x-sample-config': {
    recordsPath: 'records',
    timestampPath: 'ts',
    timestampUnit: 'SECONDS',
    sourcePath: 'source',
    sourceNumberPattern: '\\D*(\\d+)',
    sourceIndex: 1,
    sourceNodeKey: 'Device01',
    valuePath: 'value',
  },
  properties: {
    recordsPath: {
      type: 'string',
      title: '数据记录路径',
      description: '报文中遥测记录数组所在的位置，可从样例选择',
      'x-group': 'mapping',
      'x-editor': 'path-picker',
    },
    timestampPath: {
      type: 'string',
      title: '时间字段路径',
      description: '报文中的时间字段，可从样例选择',
      'x-group': 'mapping',
      'x-editor': 'path-picker',
    },
    timestampUnit: {
      type: 'string',
      title: '时间单位',
      description: '时间字段的单位',
      enum: ['SECONDS', 'MILLIS', 'ISO_LOCAL'],
      'x-group': 'mapping',
    },
    zoneOffsetHours: {
      type: 'integer',
      title: '时区偏移（小时）',
      description: 'ISO_LOCAL 时间使用的时区偏移',
      'x-group': 'advanced',
    },
    sourcePath: {
      type: 'string',
      title: '来源字段路径',
      description: '相对单条记录中来源编号的字段，如 source；下拉已从样例的第一条记录取路径',
      'x-group': 'mapping',
      'x-editor': 'path-picker',
      'x-path-base': 'records.0',
    },
    sourceIndex: {
      type: 'integer',
      title: '来源编号',
      description: '来源字段解析出的设备编号，如 Device01 中的 01 → 1；只填当前选中属性对应的编号',
      'x-group': 'mapping',
      'x-mode': 'single',
    },
    valuePath: {
      type: 'string',
      title: '取值路径',
      description: '相对单条记录中属性值的字段，如 value；下拉已从样例的第一条记录取路径',
      'x-group': 'mapping',
      'x-mode': 'single',
      'x-editor': 'path-picker',
      'x-path-base': 'records.0',
    },
    sourceNodeKey: {
      type: 'string',
      title: '来源设备键',
      description: '按设备过滤上报，留空表示不过滤',
      'x-group': 'mapping',
      'x-mode': 'single',
    },
    sourceNumberPattern: {
      type: 'string',
      title: '来源编号规则',
      description: '正则第一个捕获组作为编号，如 \\D*(\\d+)；一般无需修改',
      default: '\\D*(\\d+)',
      'x-group': 'advanced',
    },
    ignoredSources: {
      type: 'array',
      title: '忽略的来源',
      description: '匹配到的来源编号不产生事件',
      items: { type: 'string' },
      'x-group': 'advanced',
    },
    mappings: {
      type: 'array',
      title: '编号区间映射',
      description: '批量模式：按来源编号区间生成多个属性标识；单属性模式下由界面自动生成，无需填写',
      'x-group': 'mapping',
      'x-mode': 'batch',
      'x-editor': 'range-map',
      items: {
        type: 'object',
        required: ['indexMin', 'indexMax', 'valuePath'],
        properties: {
          indexMin: { type: 'integer', title: '起始编号' },
          indexMax: { type: 'integer', title: '结束编号' },
          indexSubtract: { type: 'integer', title: '编号减去', description: '计算属性标识后缀时减去的数值' },
          sourceNodeKey: { type: 'string', title: '来源设备键' },
          identifierPrefix: { type: 'string', title: '属性标识前缀' },
          identifierWidth: { type: 'integer', title: '编号位数', description: '不足位数时左侧补零' },
          identifier: { type: 'string', title: '精确属性标识', description: '填写后覆盖前缀+编号规则' },
          valuePath: {
            type: 'string',
            title: '取值路径',
            description: '相对单条记录中属性值的字段，如 value',
            'x-editor': 'path-picker',
            'x-path-base': 'records.0',
          },
        },
      },
    },
    outbound: {
      type: 'object',
      title: '命令上下文',
      description: '命令下发的频道与载荷模板',
      'x-group': 'command',
      required: ['channelTemplate', 'payloadTemplate'],
      properties: {
        channelTemplate: { type: 'string', title: '命令频道模板' },
        payloadTemplate: { type: 'object', title: '命令载荷模板' },
        qos: { type: 'integer', title: 'QoS' },
      },
    },
  },
} as unknown as JsonSchema

const CAPABILITIES: readonly Capability[] = [
  {
    capabilityKey: 'MODBUS_TCP',
    displayName: 'Modbus TCP',
    vendor: '通用',
    version: '1.0.0',
    transport: 'TCP',
    operations: ['DECODE', 'ENCODE'],
    configSchema: MODBUS_CONFIG_SCHEMA,
    bindingSchema: MODBUS_BINDING_SCHEMA,
    defaultConfig: MODBUS_DEFAULT_CONFIG,
    schemaVersion: '1',
    pushIngestion: false,
  },
  {
    capabilityKey: 'S7',
    displayName: 'Siemens S7',
    vendor: 'Siemens',
    version: '1.0.0',
    transport: 'POLLING',
    operations: ['DECODE', 'ENCODE'],
    configSchema: S7_CONFIG_SCHEMA,
    bindingSchema: S7_BINDING_SCHEMA,
    defaultConfig: S7_DEFAULT_CONFIG,
    schemaVersion: '1',
    pushIngestion: false,
  },
  {
    capabilityKey: 'SIXIN_WG',
    displayName: '四信网关',
    vendor: '四信',
    version: '1.0.0',
    transport: 'MQTT',
    operations: ['DECODE'],
    configSchema: SIXIN_CONFIG_SCHEMA,
    bindingSchema: SIXIN_BINDING_SCHEMA,
    defaultConfig: SIXIN_DEFAULT_CONFIG as unknown as Record<string, unknown>,
    schemaVersion: '1',
    pushIngestion: true,
  },
  {
    capabilityKey: 'SIXIN_WG_DIANLI',
    displayName: '四信网关-电力',
    vendor: '四信',
    version: '1.0.0',
    transport: 'MQTT',
    operations: ['ENCODE'],
    configSchema: SIXIN_CONFIG_SCHEMA,
    bindingSchema: SIXIN_BINDING_SCHEMA,
    defaultConfig: SIXIN_DEFAULT_CONFIG as unknown as Record<string, unknown>,
    schemaVersion: '1',
    pushIngestion: true,
  },
  {
    capabilityKey: 'XUNRAO_WG1',
    displayName: '讯饶网关',
    vendor: '讯饶',
    version: '1.0.0',
    transport: 'MQTT',
    operations: ['DECODE'],
    configSchema: XUNRAO_CONFIG_SCHEMA,
    bindingSchema: XUNRAO_BINDING_SCHEMA,
    defaultConfig: XUNRAO_DEFAULT_CONFIG as unknown as Record<string, unknown>,
    schemaVersion: '1',
    pushIngestion: true,
  },
  {
    capabilityKey: 'XUNRAO_WG1_KK',
    displayName: '讯饶网关-空开',
    vendor: '讯饶',
    version: '1.0.0',
    transport: 'MQTT',
    operations: ['ENCODE'],
    configSchema: XUNRAO_CONFIG_SCHEMA,
    bindingSchema: XUNRAO_BINDING_SCHEMA,
    defaultConfig: XUNRAO_DEFAULT_CONFIG as unknown as Record<string, unknown>,
    schemaVersion: '1',
    pushIngestion: true,
  },
]

/** 与 Kotlin `DriverCatalog.listCapabilities()` 一致：按 (vendor, displayName) 码点序。 */
export function listCapabilities(): readonly Capability[] {
  return [...CAPABILITIES].sort(
    (a, b) => (a.vendor < b.vendor ? -1 : a.vendor > b.vendor ? 1 : 0)
      || (a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0),
  )
}

/** Kotlin `ThingModelIngestionRuntime.connectionSchema` / `bindingSchema`。 */
export function genericSchemas(): { readonly connectionSchema: JsonSchema; readonly bindingSchema: JsonSchema } {
  return { connectionSchema: GENERIC_CONNECTION_SCHEMA, bindingSchema: GENERIC_BINDING_SCHEMA }
}
