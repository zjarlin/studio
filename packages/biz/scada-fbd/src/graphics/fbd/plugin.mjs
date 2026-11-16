import { FBD_BLOCKS, dataPorts } from '@scada-kernel/graphics/fbd/model.mjs'

const titles = {
  source: '数据源',
  constant: '数值常量',
  boolean: '布尔常量',
  add: '加法',
  subtract: '减法',
  multiply: '乘法',
  divide: '除法',
  clamp: '限幅',
  greater: '大于',
  and: '与',
  or: '或',
  not: '非',
  select: '条件选择'
}

// 只贡献现有画布的图元定义，完全不装配 BaklavaJS 的渲染器。
export const FBD_PLUGIN = {
  id: 'scada-fbd',
  symbols: Object.keys(FBD_BLOCKS).map((type) => {
    const ports = dataPorts({ symbol: 'fbd-' + type })
    return {
      id: 'fbd-' + type,
      name: titles[type],
      category: 'fbd',
      width: 160,
      height: 128,
      parts: [
        {
          id: 'body',
          d: 'M 8 8 H 152 V 120 H 8 Z',
          fill: 'body',
          stroke: 'accent',
          strokeWidth: 2
        },
        {
          id: 'title',
          text: type.toUpperCase(),
          x: 80,
          y: 22,
          fontSize: 13,
          fill: 'outline'
        },
        ...ports.map((port) => ({
          id: port.id,
          text: port.id,
          x: port.direction === 'input' ? 22 : 138,
          y: port.y,
          fontSize: 11,
          fill: 'accent'
        }))
      ],
      ports: ports.map(({ id, x, y }) => ({ id, x, y })),
      properties: ['constant', 'boolean'].includes(type)
        ? [
            {
              key: 'value',
              label: '常量值',
              kind: type === 'boolean' ? 'boolean' : 'number',
              default: type === 'boolean' ? false : 0
            }
          ]
        : []
    }
  })
}

export const FBD_SYMBOLS = FBD_PLUGIN.symbols.map(({ id, ...symbol }) => ({
  ...symbol,
  code: id,
  signals: []
}))
