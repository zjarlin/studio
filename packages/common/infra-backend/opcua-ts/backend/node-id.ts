/**
 * OPC UA NodeId 文本的纯解析入口。
 *
 * 协议包内部的 `OpcUaSession` 一直直接用 `node-opcua-nodeid` 的 `resolveNodeId()`；
 * 业务包（装配保存、事件绑定）也需要在**不建链**时判断用户填的地址能不能解析成
 * NodeId，但不应该为了这一个纯函数去直接依赖 `node-opcua-*`。把协议知识留在
 * 协议包里，业务侧只拿「合法 / 不合法」的结论。
 *
 * 这里不缓存、不规范化：同一串地址在保存期与运行期必须走同一个解析器，
 * 否则「保存通过、采集报错」又会出现。
 */
import { resolveNodeId } from 'node-opcua-nodeid'

/** 解析 OPC UA NodeId 文本；不合法时抛错（错误来自 `node-opcua-nodeid`）。 */
export function parseNodeId(address: string): void {
  resolveNodeId(address)
}
