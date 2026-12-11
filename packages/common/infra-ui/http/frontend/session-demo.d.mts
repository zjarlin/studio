/** 演示模式请求端口；实现由系统演示包提供。 */
export interface DemoTransport {
  request(method: string, options: Record<string, unknown>): Promise<unknown>
}
