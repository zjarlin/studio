/**
 * 示例功能包的对外契约。
 *
 * 这里回答两个问题：「后台配置这个对象长什么样」与「页面能向它要什么」。
 * 页面只从这里取类型与 token；HTTP 实现在 `shared/api.ts`，换数据源
 * （演示数据、内存桩、sidecar）只换 provider，页面一行不改。
 */

/** 后台公开配置的返回结构；示例只读取最少的几个字段。 */
export interface DemoConfigVO {
  enabled?: boolean
  type?: string
}

/**
 * 服务契约即运行时 token：抽象类既是类型，也是容器里的注册键。
 *
 * 示例接口是匿名可读的（登录前后都能调用），所以这里的默认实现对认证不做任何假设：
 * 认证、前缀、超时都由宿主绑定的 `HOST_REQUEST_CLIENT` 决定。
 */
export abstract class DemoConfigService {
  abstract getConfig(signal?: AbortSignal): Promise<DemoConfigVO>
}
