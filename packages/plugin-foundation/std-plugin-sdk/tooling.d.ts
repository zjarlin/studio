/**
 * 通用工具与资源的传输无关注册层。
 *
 * `@Tool` / `@Resource` 只把声明挂到方法原型上；服务实例注册进本注册表后，
 * 才会生成给 Pi 或 MCP 使用的描述符。元数据与实现放在同一处，不需要维护第二份
 * 工具名清单，也不会在模块 import 时产生全局副作用。
 */
export type ToolEffect = 'read' | 'preview' | 'write' | 'execute' | 'admin'
export type ToolConfirmation = 'none' | 'preview' | 'explicit'
export interface ToolMetadata {
  /** 稳定领域能力标识，例如 demo.item.read。 */
  id: string
  /** 给模型/provider 的工具名；省略时由 id 转成下划线形式。 */
  name?: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  group: string
  tags?: readonly string[]
  effect?: ToolEffect
  confirmation?: ToolConfirmation
  /** MCP 工具提示；true 表示会删除或覆盖不可逆数据。 */
  destructive?: boolean
  /** 重复提交同一输入是否安全。 */
  idempotent?: boolean
  /** 是否依赖外部系统或开放世界数据。 */
  openWorld?: boolean
  /** 资源链接模板，返回结果可供 MCP 客户端继续读取。 */
  resources?: readonly string[]
}
export interface ToolDescriptor {
  id: string
  name: string
  title: string
  description: string
  parameters: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  group: string
  tags: readonly string[]
  effect: ToolEffect
  confirmation: ToolConfirmation
  destructive: boolean
  idempotent: boolean
  openWorld: boolean
  resources: readonly string[]
}
export interface ToolCallContext {
  readonly signal?: AbortSignal
  readonly [key: string]: unknown
}
/** 与 Studio `AgentTool` 同形的结构，避免本层反向依赖 system-agent。 */
export interface AgentToolAdapter<C extends ToolCallContext = ToolCallContext> {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
  execute(args: unknown, context: C): unknown | Promise<unknown>
}
export interface ResourceMetadata {
  id: string
  uriTemplate: string
  title: string
  description: string
  mimeType?: string
  group: string
  tags?: readonly string[]
}
export interface ResourceDescriptor extends Omit<ResourceMetadata, 'tags'> {
  tags: readonly string[]
  read(
    params: Record<string, string>,
    context?: ToolCallContext,
  ): unknown | Promise<unknown>
}
type MethodKey = string | symbol
/** 同时兼容 TypeScript 旧式实验装饰器与标准 ClassMethodDecoratorContext。 */
export interface MethodDecoratorContextLike {
  readonly kind: string
  readonly name: string | symbol
  readonly static: boolean
  readonly private?: boolean
}
type DecoratedMethod<This, Args extends unknown[], Return> = (this: This, ...args: Args) => Return
type UniversalMethodDecorator = {
  (
    target: object,
    propertyKey: MethodKey,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor
  <This, Args extends unknown[], Return>(
    value: DecoratedMethod<This, Args, Return>,
    context: MethodDecoratorContextLike,
  ): DecoratedMethod<This, Args, Return>
}
/** 把类方法声明为可投影成 Pi tool / MCP tool 的领域能力。 */
export declare function Tool(metadata: ToolMetadata): UniversalMethodDecorator
/** 把类方法声明为 MCP resource reader；uriTemplate 使用 `{name}` 占位。 */
export declare function Resource(metadata: ResourceMetadata): UniversalMethodDecorator
/** 服务实例注册表；同一 id 只能对应一个活动实例。 */
export declare class ToolRegistry {
  private readonly capabilities
  private readonly toolNames
  private readonly resources
  /** 扫描一个已构造服务实例上的装饰器元数据；返回精确注销函数。 */
  register(instance: object): () => void
  list(filter?: {
    group?: string
    tags?: readonly string[]
    anyTag?: boolean
  }): ToolDescriptor[]
  call<C extends ToolCallContext>(
    id: string,
    input: unknown,
    context: C,
  ): Promise<unknown>
  toAgentTools<C extends ToolCallContext>(filter?: {
    group?: string
    tags?: readonly string[]
    anyTag?: boolean
  }): AgentToolAdapter<C>[]
  listResources(filter?: {
    group?: string
    tags?: readonly string[]
  }): Omit<ResourceDescriptor, 'read'>[]
  readResource<C extends ToolCallContext>(
    uri: string,
    context: C,
  ): Promise<unknown>
}
export {}

export interface McpHandlerOptions<C extends ToolCallContext> {
  name: string
  version: string
  instructions?: string
  registry: ToolRegistry
  filter?: {
    group?: string
    tags?: readonly string[]
    anyTag?: boolean
  }
  /** 宿主完成认证后提供调用上下文；不能从模型参数里信任 tenant。 */
  context(request: Request): C | Promise<C>
}
/** 生成可由宿主 HTTP 路由直接调用的 MCP Streamable HTTP handler。 */
export declare function createMcpHandler<C extends ToolCallContext>(
  options: McpHandlerOptions<C>,
): (request: Request, requestContext?: C) => Promise<Response>
