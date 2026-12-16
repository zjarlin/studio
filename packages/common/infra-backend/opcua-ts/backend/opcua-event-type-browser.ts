/**
 * OPC UA EventType 树浏览。
 *
 * 事件绑定只接受 ObjectType 的 NodeId。让页面手工输入 NodeId 能跑，但现场没人
 * 愿意翻 UaExpert；这里沿标准 `HasSubtype` 关系从 BaseEventType 向下浏览，返回
 * 一棵有界的事件类型树。
 *
 * 浏览是只读操作，复用采集会话。节点数与深度都由调用方给出上限，协议层再夹到
 * 安全区间，避免厂商地址空间里一个错误引用把整棵树搬进 HTTP 响应。
 */
import {
  BrowseDirection,
  makeResultMask,
  NodeClass,
  type BrowseDescriptionLike,
  type BrowseResult,
  type ClientSession,
} from 'node-opcua-client'
import { resolveNodeId, type NodeId } from 'node-opcua-nodeid'
import {
  DeviceEventConfigurationError,
  type DeviceEventTypeBrowseOptions,
  type DeviceEventTypeNode,
} from '@zjarlin/device-client-ts/shared/contract'

const DEFAULT_ROOT = 'i=2041'
const DEFAULT_MAX_DEPTH = 6
const DEFAULT_MAX_NODES = 1_000
const MAX_DEPTH_LIMIT = 16
const MAX_NODE_LIMIT = 10_000
const BROWSE_BATCH_SIZE = 64

interface MutableTypeNode {
  readonly nodeId: string
  readonly browseName: string
  readonly displayName: string
  readonly children: MutableTypeNode[]
  truncated?: boolean
}

/** 浏览一棵有界的 EventType 子树；根节点必定出现在结果里。 */
export async function browseOpcUaEventTypes(
  session: ClientSession,
  options: DeviceEventTypeBrowseOptions = {},
): Promise<DeviceEventTypeNode> {
  const rootAddress = options.rootAddress?.trim() || DEFAULT_ROOT
  const maxDepth = boundedInteger(options.maxDepth, DEFAULT_MAX_DEPTH, 0, MAX_DEPTH_LIMIT, 'maxDepth')
  const maxNodes = boundedInteger(options.maxNodes, DEFAULT_MAX_NODES, 1, MAX_NODE_LIMIT, 'maxNodes')
  let rootNodeId: NodeId
  try {
    rootNodeId = resolveNodeId(rootAddress)
  } catch (error) {
    throw new DeviceEventConfigurationError(`OPC UA 事件类型根地址无效：${messageOf(error)}`, { cause: error })
  }

  const rootNodeIdText = rootNodeId.toString()
  const root: MutableTypeNode = {
    nodeId: rootNodeIdText,
    browseName: rootAddress === DEFAULT_ROOT ? 'BaseEventType' : rootNodeIdText,
    displayName: rootAddress === DEFAULT_ROOT ? 'BaseEventType' : rootNodeIdText,
    children: [],
  }
  const visited = new Set([rootNodeIdText])
  let total = 1
  let truncated = false
  let frontier: Array<{ readonly nodeId: NodeId; readonly tree: MutableTypeNode }> = [
    { nodeId: rootNodeId, tree: root },
  ]

  for (let depth = 1; depth <= maxDepth && frontier.length > 0 && total < maxNodes; depth += 1) {
    const next: Array<{ readonly nodeId: NodeId; readonly tree: MutableTypeNode }> = []
    for (let offset = 0; offset < frontier.length; offset += BROWSE_BATCH_SIZE) {
      const batch = frontier.slice(offset, offset + BROWSE_BATCH_SIZE)
      const descriptions: BrowseDescriptionLike[] = batch.map((item) => ({
        nodeId: item.nodeId,
        referenceTypeId: resolveNodeId('HasSubtype'),
        browseDirection: BrowseDirection.Forward,
        includeSubtypes: false,
        nodeClassMask: NodeClass.ObjectType,
        resultMask: makeResultMask(
          'ReferenceType | IsForward | NodeClass | BrowseName | DisplayName | TypeDefinition',
        ),
      }))
      const results = await session.browse(descriptions)
      for (let index = 0; index < batch.length && total < maxNodes; index += 1) {
        const parent = batch[index] as { readonly nodeId: NodeId; readonly tree: MutableTypeNode }
        const result = results[index]
        if (result === undefined) {
          throw new DeviceEventConfigurationError(`OPC UA 浏览事件类型没有返回结果：${parent.nodeId.toString()}`)
        }
        const references = await allReferences(session, result, parent.nodeId.toString())
        for (const reference of references) {
          if (total >= maxNodes) break
          if (reference.nodeClass !== NodeClass.ObjectType) continue
          const nodeId = reference.nodeId?.toString() ?? ''
          if (nodeId === '' || visited.has(nodeId)) continue
          visited.add(nodeId)
          total += 1
          const browseName = reference.browseName?.name ?? nodeId
          const displayName = reference.displayName?.text?.trim() || browseName
          const child: MutableTypeNode = { nodeId, browseName, displayName, children: [] }
          parent.tree.children.push(child)
          if (reference.nodeId !== undefined) next.push({ nodeId: reference.nodeId, tree: child })
        }
      }
      if (total >= maxNodes) {
        truncated = true
        break
      }
    }
    if (depth === maxDepth && next.length > 0) truncated = true
    frontier = next
  }

  if (truncated) root.truncated = true
  sortTree(root)
  return root
}

/** 把根或单个节点上的 `HasSubtype` 结果连同续读页一起取全。 */
async function allReferences(
  session: ClientSession,
  first: BrowseResult,
  address: string,
): Promise<NonNullable<BrowseResult['references']>> {
  assertBrowseStatus(first, address)
  const references = [...(first.references ?? [])]
  let continuationPoint = first.continuationPoint
  while (continuationPoint !== null && continuationPoint !== undefined) {
    const next = await session.browseNext(continuationPoint, false)
    assertBrowseStatus(next, address)
    references.push(...(next.references ?? []))
    continuationPoint = next.continuationPoint
  }
  return references
}

function assertBrowseStatus(result: BrowseResult, address: string): void {
  if (result.statusCode === undefined || result.statusCode.isGood()) return
  throw new DeviceEventConfigurationError(
    `OPC UA 浏览事件类型失败（${address}）：${result.statusCode.toString()}`,
  )
}

function sortTree(node: MutableTypeNode): void {
  node.children.sort((left, right) => left.displayName.localeCompare(right.displayName, 'zh-CN'))
  for (const child of node.children) sortTree(child)
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new DeviceEventConfigurationError(`${name} 必须是 ${min} 到 ${max} 之间的整数`)
  }
  return value
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
