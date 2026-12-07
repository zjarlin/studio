/**
 * worker 装载源码驱动所需的最小形状。
 *
 * 持久化表与 SQL 住在 `iot-driver` 包；worker 只认「源码 + 协议 + 版本」。
 * 这个类型放在 `shared/` 是为了让宿主的 worker 选项与运行时实现共用一份，
 * 不必让 `shared` 反向依赖 `backend/` 的加载器。
 */
export interface RuntimeDriverSource {
  readonly id?: string
  readonly protocol: string
  readonly name?: string
  readonly source: string
  readonly version: number
  readonly hash: string
}
