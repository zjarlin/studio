// 功能块目录同时定义计算端口和画布端口；工艺管线不参与求值。
export const FBD_BLOCKS = {
  source: { inputs: {}, output: 'any' },
  constant: { inputs: {}, output: 'number' },
  boolean: { inputs: {}, output: 'boolean' },
  add: { inputs: { a: 'number', b: 'number' }, output: 'number' },
  subtract: { inputs: { a: 'number', b: 'number' }, output: 'number' },
  multiply: { inputs: { a: 'number', b: 'number' }, output: 'number' },
  divide: { inputs: { a: 'number', b: 'number' }, output: 'number' },
  clamp: {
    inputs: { value: 'number', min: 'number', max: 'number' },
    output: 'number'
  },
  greater: { inputs: { a: 'number', b: 'number' }, output: 'boolean' },
  and: { inputs: { a: 'boolean', b: 'boolean' }, output: 'boolean' },
  or: { inputs: { a: 'boolean', b: 'boolean' }, output: 'boolean' },
  not: { inputs: { value: 'boolean' }, output: 'boolean' },
  select: {
    inputs: { condition: 'boolean', yes: 'any', no: 'any' },
    output: 'any'
  }
}

export function blockType(node) {
  const type = node?.symbol?.startsWith('fbd-') ? node.symbol.slice(4) : ''
  return Object.hasOwn(FBD_BLOCKS, type) ? type : undefined
}

export function dataPorts(node) {
  const type = blockType(node)
  if (type) {
    const block = FBD_BLOCKS[type]
    return [
      ...Object.entries(block.inputs).map(([id, dataType], index) => ({
        id,
        dataType,
        direction: 'input',
        x: 0,
        y: 36 + index * 30
      })),
      { id: 'out', dataType: block.output, direction: 'output', x: 160, y: 66 }
    ]
  }
  if (!('symbol' in node) && node.kind !== 'text') {
    return []
  }
  return [
    {
      id: 'data:value',
      dataType: 'any',
      direction: 'input',
      x: 0,
      y: 'height' in node ? node.height / 2 : 32
    },
    ...('symbol' in node
      ? [
          {
            id: 'data:fillFraction',
            dataType: 'number',
            direction: 'input',
            x: 0,
            y: 64
          },
          {
            id: 'data:state',
            dataType: 'boolean',
            direction: 'input',
            x: 0,
            y: 96
          },
          {
            id: 'data:speed',
            dataType: 'number',
            direction: 'input',
            x: 0,
            y: 128
          }
        ]
      : [])
  ]
}

function fail(condition, code) {
  if (condition) {
    throw new Error('fbd.' + code)
  }
}

// 保存草稿允许暂未接齐输入，但已连接的图必须无环、类型相容且每个输入只有一条线。
export function validateDataGraph(scene) {
  const nodes = new Map([...scene.nodes, ...(scene.shapes ?? [])].map((node) => [node.id, node]))
  const occupied = new Set()
  const edges = new Map()
  for (const node of scene.nodes) {
    const type = blockType(node)
    fail(node.symbol.startsWith('fbd-') && !type, 'unknownBlock')
    if (type === 'constant') {
      fail(
        node.config?.value !== undefined &&
          (typeof node.config.value !== 'number' || !Number.isFinite(node.config.value)),
        'invalidConstant'
      )
    }
    if (type === 'boolean') {
      fail(
        node.config?.value !== undefined && typeof node.config.value !== 'boolean',
        'invalidConstant'
      )
    }
    fail(type && type !== 'source' && Boolean(node.binding), 'bindingConflict')
  }
  for (const line of scene.connections) {
    fail(line.kind !== undefined && line.kind !== 'data', 'invalidConnection')
    const from = nodes.get(line.from?.node)
    const to = nodes.get(line.to?.node)
    if (line.kind !== 'data') {
      fail(Boolean(blockType(from) || blockType(to)), 'useDataConnection')
      continue
    }
    fail(!from || !to || !blockType(from), 'invalidConnection')
    const output = dataPorts(from).find(
      (port) => port.id === line.from.port && port.direction === 'output'
    )
    const input = dataPorts(to).find(
      (port) => port.id === line.to.port && port.direction === 'input'
    )
    fail(!output || !input, 'invalidConnection')
    fail(
      output.dataType !== 'any' && input.dataType !== 'any' && output.dataType !== input.dataType,
      'typeMismatch'
    )
    const target = to.id + ':' + input.id
    fail(occupied.has(target), 'duplicateInput')
    fail(!blockType(to) && Boolean(to.binding), 'bindingConflict')
    fail(Boolean(to.input), 'readOnlyOutput')
    occupied.add(target)
    edges.set(from.id, [...(edges.get(from.id) ?? []), to.id])
  }
  const done = new Set()
  const visiting = new Set()
  function visit(id) {
    fail(visiting.has(id), 'cycle')
    if (done.has(id)) {
      return
    }
    visiting.add(id)
    for (const next of edges.get(id) ?? []) {
      visit(next)
    }
    visiting.delete(id)
    done.add(id)
  }
  for (const id of nodes.keys()) {
    visit(id)
  }
}
