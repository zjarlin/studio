/**
 * 契约描述符的**宿主内唯一模型名**。
 *
 * `grm-db` 的 `descriptorOfModelNamed()` 只按名字在进程级登记表里查找；同一个
 * 进程同时加载两份契约时，如果模型名都只是 `Contract${className}`，第二个宿主
 * 的读写会命中先登记的那份描述符。即使两次登记分属不同 owner，名称相同仍会把
 * 表名、列集与主键事实串到一起。
 *
 * 因此名字在 `descriptorOf()` 生成描述符时绑定到**当前规格对象**。读、写与事务
 * 锁复核随后都通过同一个 {@link modelNameOf} 取回它，不会再经过一次含糊的全局
 * 名称匹配。未经过目录加载的手工规格保留旧名字，兼容既有夹具与无容器路径。
 */
import type { ContractCrudSpec } from '../model/contract-spec.ts'

/** 规格对象 → 本次加载登记的描述符名。 */
const names = new WeakMap<ContractCrudSpec, string>()

/** 进程内序号只隔离描述符身份，不参与任何 bigint 业务编号。 */
let sequence = 0

/**
 * 给一条规格分配唯一描述符名。
 *
 * 同名规格重复调用返回同一个名字，避免同一份目录里的读写在重复构造描述符后
 * 分叉。序号只在进程内递增，不落库、不进协议响应。
 */
export function bindModelNameOf(spec: ContractCrudSpec): string {
  const existing = names.get(spec)
  if (existing !== undefined) return existing
  sequence += 1
  const name = `Contract${spec.className}@${sequence}`
  names.set(spec, name)
  return name
}

/** 规格对应的描述符名；目录内的规格走 {@link bindModelNameOf} 的唯一值。 */
export function modelNameOf(spec: ContractCrudSpec): string {
  return names.get(spec) ?? `Contract${spec.className}`
}
