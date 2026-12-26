import { describe, expect, test } from 'bun:test'
import {
  AttributeIds,
  NodeClass,
  StatusCodes,
  type BrowseResult,
  type ClientSession,
} from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import { browseOpcUaChildren } from '../../backend/opcua/opcua-node-browser.ts'

interface Edge {
  readonly nodeId: string
  readonly name: string
  readonly nodeClass: NodeClass
}

function fakeSession(
  graph: Readonly<Record<string, readonly Edge[]>>,
  dataTypes: Readonly<Record<string, string>> = {},
): ClientSession {
  return {
    async browse(descriptions: readonly ({ nodeId?: { toString(): string } } | string)[]): Promise<BrowseResult[]> {
      return descriptions.map((description) => {
        const key = typeof description === 'string'
          ? resolveNodeId(description).toString()
          : description.nodeId?.toString() ?? ''
        const edges = graph[key] ?? []
        return {
          statusCode: StatusCodes.Good,
          references: edges.map((edge) => ({
            nodeId: resolveNodeId(edge.nodeId),
            browseName: { namespaceIndex: 0, name: edge.name },
            displayName: { text: edge.name },
            nodeClass: edge.nodeClass,
          })),
          continuationPoint: null,
        } as unknown as BrowseResult
      })
    },
    async browseNext(): Promise<BrowseResult> {
      return { statusCode: StatusCodes.Good, references: [], continuationPoint: null } as unknown as BrowseResult
    },
    async read(nodes: readonly { nodeId: { toString(): string }; attributeId: number }[]) {
      return nodes.map((node) => {
        const typeId = dataTypes[node.nodeId.toString()]
        return {
          statusCode: StatusCodes.Good,
          value: typeId === undefined ? undefined : { value: resolveNodeId(typeId) },
          attributeId: AttributeIds.DataType,
        }
      })
    },
  } as unknown as ClientSession
}

describe('OPC UA 地址空间一层浏览', () => {
  test('展开 Objects 下的对象与变量，并给出内置数据类型', async () => {
    const session = fakeSession({
      'ns=0;i=85': [
        { nodeId: 'ns=2;s=PLC', name: 'PLC', nodeClass: NodeClass.Object },
        { nodeId: 'ns=2;s=Temperature', name: 'Temperature', nodeClass: NodeClass.Variable },
        { nodeId: 'ns=0;i=2253', name: 'Server', nodeClass: NodeClass.Object },
      ],
    }, {
      'ns=2;s=Temperature': 'i=11',
    })
    const nodes = await browseOpcUaChildren(session)
    expect(nodes.map((node) => node.browseName)).toEqual(['PLC', 'Server', 'Temperature'])
    const temperature = nodes.find((node) => node.browseName === 'Temperature')
    expect(temperature?.nodeClass).toBe('Variable')
    expect(temperature?.dataType).toBe('float64')
    expect(nodes.find((node) => node.browseName === 'PLC')?.hasChildren).toBe(true)
  })

  test('坏地址在发请求前拒绝', async () => {
    const session = fakeSession({})
    await expect(browseOpcUaChildren(session, 'not a node')).rejects.toThrow(/浏览地址无效/)
  })
})
