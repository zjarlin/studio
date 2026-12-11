/**
 * 已启用运行期驱动的**只读目录投影**。
 *
 * 这个文件只读落库的 `descriptor` 快照，不执行作者源码。HTTP 进程的驱动目录、
 * 组件协议下拉和装配保存期的协议匹配都需要「现在启用了哪些自定义协议」，
 * 但那些请求不该触发一段任意 TypeScript 的执行。源码执行仍只发生在保存、启用
 * 与采集 worker 装载三个时刻。
 *
 * 坏声明在这里被**跳过**而不是整体失败：驱动运行时阵列已经有单独一张红色卡片，组件页
 * 和装配保存不该因为一条手工改坏的记录全部不可用。采集 worker 走严格入口
 * （`loadEnabledDriverSources()`），那里会响亮失败，避免「启用着却没在采集」。
 */
import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import { driverDescriptorsWithRuntime, visibleDriversWithRuntime } from '../catalog/driver-catalog.ts'
import { libraryDescriptorOf } from './descriptor.ts'
import { loadEnabledDriverSourcesLenient, type DriverSourceDbPort } from './repository.ts'

/** 已启用且声明可解析的运行期驱动 → 与 `plc4x-ts` 同形的目录声明。 */
export async function enabledRuntimeDescriptors(
  db: DriverSourceDbPort,
): Promise<readonly PlcDriverDescriptor[]> {
  const sources = await loadEnabledDriverSourcesLenient(db)
  return sources.map((item) => libraryDescriptorOf(item.descriptor))
}

/**
 * 请求侧的**全量目录声明**：静态内置 + 已启用运行期。
 *
 * 装配保存期的协议匹配和可见协议下拉共用这一份。它只读声明快照，不执行源码，
 * 因此普通 HTTP 请求也能安全调用。坏行由宽松读取跳过，见本文件头。
 */
export async function driverDescriptorsForRequest(
  db: DriverSourceDbPort,
): Promise<readonly PlcDriverDescriptor[]> {
  return driverDescriptorsWithRuntime(await enabledRuntimeDescriptors(db))
}

/**
 * 请求侧的**界面协议目录**：静态内置 + 已启用运行期，按「可注册」同一判据过滤。
 *
 * `runtimeProtocols` 只包含落库的启用行，因此一条只在日志/进程里注册过、库中没有
 * 启用记录的协议不会出现在此处 —— HTTP 进程无法验证 worker 的装载状态，宁可少
 * 展示也不让用户选到一个当前没有采集实现的协议。
 */
export async function visibleDriverDirectoryForRequest(
  db: DriverSourceDbPort,
): Promise<ReturnType<typeof visibleDriversWithRuntime>> {
  const runtime = await enabledRuntimeDescriptors(db)
  const descriptors = driverDescriptorsWithRuntime(runtime)
  return visibleDriversWithRuntime(descriptors, runtime.map((item) => item.protocol))
}
