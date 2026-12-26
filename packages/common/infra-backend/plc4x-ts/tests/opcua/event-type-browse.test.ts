import { describe, expect, test } from 'bun:test'
import {
  NodeClass,
  StatusCodes,
  type BrowseDescriptionLike,
  type BrowseResult,
  type ClientSession,
} from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import { isDeviceEventConfigurationError } from '../../shared/device/contract.ts'
import { browseOpcUaEventTypes } from '../../backend/opcua/opcua-event-type-browser.ts'
import { createOpcUaDeviceClient } from '../../backend/opcua/opcua-client.ts'

interface Edge {
  readonly nodeId: string
  readonly name: string
  readonly nodeClass?: NodeClass
}

/** 按 NodeId 返回固定 HasSubtype 引用的最小 ClientSession。 */
function fakeSession(
  graph: Readonly<Record<string, readonly Edge[]>>,
  continuation?: Readonly<Record<string, readonly Edge[]>>,
): { readonly session: ClientSession; readonly browsed: string[] } {
  const browsed: string[] = []
  const session = {
    async browse(descriptions: readonly BrowseDescriptionLike[]): Promise<BrowseResult[]> {
      return descriptions.map((description) => {
        const key = typeof description === 'string'
          ? resolveNodeId(description).toString()
          : description.nodeId?.toString() ?? ''
        browsed.push(key)
        const edges = graph[key] ?? []
        return {
          statusCode: StatusCodes.Good,
          references: edges.map((edge) => ({
            nodeId: resolveNodeId(edge.nodeId),
            browseName: { namespaceIndex: 0, name: edge.name },
            displayName: { text: edge.name },
            nodeClass: edge.nodeClass ?? NodeClass.ObjectType,
          })),
          continuationPoint: continuation === undefined ? null : Buffer.from([key.length]),
        } as unknown as BrowseResult
      })
    },
    async browseNext(): Promise<BrowseResult> {
      const edges = continuation?.['ns=0;i=2041'] ?? []
      return {
        statusCode: StatusCodes.Good,
        references: edges.map((edge) => ({
          nodeId: resolveNodeId(edge.nodeId),
          browseName: { namespaceIndex: 0, name: edge.name },
          displayName: { text: edge.name },
          nodeClass: edge.nodeClass ?? NodeClass.ObjectType,
        })),
        continuationPoint: null,
      } as unknown as BrowseResult
    },
  } as unknown as ClientSession
  return { session, browsed }
}

describe('OPC UA 事件类型树浏览', () => {
  test('OPC UA 客户端声明事件类型浏览能力', () => {
    expect(createOpcUaDeviceClient().supportsEventTypeBrowse).toBe(true)
  })

  test('沿 HasSubtype 展开 ObjectType，跳过非类型节点并按名称排序', async () => {
    const { session } = fakeSession({
      'ns=0;i=2041': [
        { nodeId: 'ns=0;i=2782', name: 'ConditionType' },
        { nodeId: 'ns=0;i=2041', name: 'BaseEventType' },
        { nodeId: 'ns=2;s=Variable', name: 'Variable', nodeClass: NodeClass.Variable },
      ],
      'ns=0;i=2782': [
        { nodeId: 'ns=2;s=LimitAlarmType', name: 'LimitAlarmType' },
      ],
    })
    const tree = await browseOpcUaEventTypes(session)
    expect(tree.nodeId).toBe('ns=0;i=2041')
    expect(tree.displayName).toBe('BaseEventType')
    expect(tree.children.map((node) => node.displayName)).toEqual(['ConditionType'])
    expect(tree.children[0]?.children.map((node) => node.nodeId)).toEqual(['ns=2;s=LimitAlarmType'])
  })

  test('续读页会合并到同一父节点', async () => {
    const { session } = fakeSession(
      {
        'ns=0;i=2041': [{ nodeId: 'ns=2;s=A', name: 'A' }],
      },
      {
        'ns=0;i=2041': [{ nodeId: 'ns=2;s=B', name: 'B' }],
      },
    )
    const tree = await browseOpcUaEventTypes(session)
    expect(tree.children.map((node) => node.nodeId)).toEqual(['ns=2;s=A', 'ns=2;s=B'])
  })

  test('深度、节点数有界，maxDepth=0 只返回根', async () => {
    const { session, browsed } = fakeSession({
      'ns=0;i=2041': [
        { nodeId: 'ns=2;s=A', name: 'A' },
        { nodeId: 'ns=2;s=B', name: 'B' },
        { nodeId: 'ns=2;s=C', name: 'C' },
      ],
      'ns=2;s=A': [{ nodeId: 'ns=2;s=A1', name: 'A1' }],
    })
    const shallow = await browseOpcUaEventTypes(session, { maxDepth: 1, maxNodes: 10 })
    expect(shallow.children.map((node) => node.nodeId)).toEqual(['ns=2;s=A', 'ns=2;s=B', 'ns=2;s=C'])
    expect(shallow.children.every((node) => node.children.length === 0)).toBe(true)
    expect(shallow.truncated).toBe(true)

    const bounded = await browseOpcUaEventTypes(session, { maxDepth: 5, maxNodes: 2 })
    expect(bounded.children).toHaveLength(1)
    expect(bounded.truncated).toBe(true)

    browsed.length = 0
    const rootOnly = await browseOpcUaEventTypes(session, { maxDepth: 0 })
    expect(rootOnly.children).toEqual([])
    expect(browsed).toEqual([])
    expect(rootOnly.truncated).toBeUndefined()
  })

  test('非法根地址是永久配置错误；服务端 Bad 也按配置错误返回', async () => {
    const invalid = await browseOpcUaEventTypes(
      fakeSession({}).session,
      { rootAddress: 'not-a-node-id' },
    ).catch((caught: unknown) => caught)
    expect(isDeviceEventConfigurationError(invalid)).toBe(true)

    const session = {
      async browse(): Promise<BrowseResult[]> {
        return [{ statusCode: StatusCodes.BadNodeIdUnknown, references: [], continuationPoint: null } as unknown as BrowseResult]
      },
    } as unknown as ClientSession
    const bad = await browseOpcUaEventTypes(session).catch((caught: unknown) => caught)
    expect(isDeviceEventConfigurationError(bad)).toBe(true)
    expect(String((bad as Error).message)).toContain('BadNodeIdUnknown')

    const bounded = await browseOpcUaEventTypes(
      fakeSession({}).session,
      { maxDepth: 99 },
    ).catch((caught: unknown) => caught)
    expect(isDeviceEventConfigurationError(bounded)).toBe(true)
  })
})
