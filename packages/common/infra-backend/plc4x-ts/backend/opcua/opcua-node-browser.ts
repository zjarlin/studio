/**
 * OPC UA 地址空间一层浏览。
 *
 * 组态选点需要从 Objects 往下展开对象与变量，不能把整棵厂商树一次搬进响应。
 * 这里只返回指定节点的直接子节点；续读页合并，节点数有上限。
 */
import {
  AttributeIds,
  BrowseDirection,
  NodeClass,
  TimestampsToReturn,
  makeResultMask,
  type BrowseDescriptionLike,
  type BrowseResult,
  type ClientSession,
} from 'node-opcua-client'
import { resolveNodeId, type NodeId } from 'node-opcua-nodeid'

const DEFAULT_ROOT = 'i=85'
const DEFAULT_MAX_NODES = 200
const MAX_NODE_LIMIT = 1_000

/** 一层浏览结果里的一个子节点。 */
export interface OpcUaBrowseNode {
  readonly nodeId: string
  readonly browseName: string
  readonly displayName: string
  readonly nodeClass: string
  readonly hasChildren: boolean
  readonly dataType?: string
}

const DATA_TYPE_NAMES: Readonly<Record<string, string>> = {
  'ns=0;i=1': 'boolean',
  'ns=0;i=2': 'int8',
  'ns=0;i=3': 'uint8',
  'ns=0;i=4': 'int16',
  'ns=0;i=5': 'uint16',
  'ns=0;i=6': 'int32',
  'ns=0;i=7': 'uint32',
  'ns=0;i=8': 'int64',
  'ns=0;i=9': 'uint64',
  'ns=0;i=10': 'float32',
  'ns=0;i=11': 'float64',
  'ns=0;i=12': 'string',
}

/** 浏览 `address` 的直接子节点；缺省从 ObjectsFolder（i=85）开始。 */
export async function browseOpcUaChildren(
  session: ClientSession,
  address = DEFAULT_ROOT,
  maxNodes = DEFAULT_MAX_NODES,
): Promise<readonly OpcUaBrowseNode[]> {
  const rootAddress = address.trim() || DEFAULT_ROOT
  const limit = boundedMaxNodes(maxNodes)
  let nodeId: NodeId
  try {
    nodeId = resolveNodeId(rootAddress)
  } catch (error) {
    throw new Error(`OPC UA 浏览地址无效：${messageOf(error)}`)
  }

  const description: BrowseDescriptionLike = {
    nodeId,
    referenceTypeId: resolveNodeId('HierarchicalReferences'),
    browseDirection: BrowseDirection.Forward,
    includeSubtypes: true,
    nodeClassMask: NodeClass.Object | NodeClass.Variable | NodeClass.Method,
    resultMask: makeResultMask('ReferenceType | IsForward | NodeClass | BrowseName | DisplayName | TypeDefinition'),
  }
  const results = await session.browse([description])
  const first = results[0]
  if (first === undefined) throw new Error(`OPC UA 浏览没有返回结果：${nodeId.toString()}`)
  const references = await allReferences(session, first, nodeId.toString())
  const picked = references.slice(0, limit)
  const nodes: OpcUaBrowseNode[] = picked.map((reference) => {
    const childId = reference.nodeId?.toString() ?? ''
    const browseName = reference.browseName?.name ?? childId
    const nodeClass = nodeClassName(reference.nodeClass)
    return {
      nodeId: childId,
      browseName,
      displayName: reference.displayName?.text?.trim() || browseName,
      nodeClass,
      hasChildren: nodeClass === 'Object' || nodeClass === 'Variable',
    }
  }).filter((node) => node.nodeId !== '')

  const variables = nodes.filter((node) => node.nodeClass === 'Variable')
  if (variables.length === 0) return sortNodes(nodes)

  const reads = await session.read(
    variables.map((node) => ({ nodeId: resolveNodeId(node.nodeId), attributeId: AttributeIds.DataType })),
    TimestampsToReturn.Neither,
  )
  const types = new Map<string, string>()
  variables.forEach((node, index) => {
    const value = reads[index]?.value?.value
    const text = value === undefined || value === null ? '' : String(value)
    const mapped = DATA_TYPE_NAMES[text] ?? DATA_TYPE_NAMES[normalizeDataTypeId(text)]
    if (mapped !== undefined) types.set(node.nodeId, mapped)
  })
  return sortNodes(nodes.map((node) => {
    const dataType = types.get(node.nodeId)
    return dataType === undefined ? node : { ...node, dataType }
  }))
}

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
  throw new Error(`OPC UA 浏览失败（${address}）：${result.statusCode.toString()}`)
}

function nodeClassName(value: number | undefined): string {
  if (value === NodeClass.Object) return 'Object'
  if (value === NodeClass.Variable) return 'Variable'
  if (value === NodeClass.Method) return 'Method'
  if (value === NodeClass.ObjectType) return 'ObjectType'
  if (value === NodeClass.VariableType) return 'VariableType'
  return 'Unspecified'
}

function normalizeDataTypeId(text: string): string {
  if (text.startsWith('ns=0;i=')) return text
  if (/^i=\d+$/.test(text)) return `ns=0;${text}`
  return text
}

function sortNodes(nodes: readonly OpcUaBrowseNode[]): OpcUaBrowseNode[] {
  return [...nodes].sort((left, right) => left.displayName.localeCompare(right.displayName, 'zh-CN'))
}

function boundedMaxNodes(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_NODE_LIMIT) {
    throw new Error(`maxNodes 必须是 1 到 ${MAX_NODE_LIMIT} 之间的整数`)
  }
  return value
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
