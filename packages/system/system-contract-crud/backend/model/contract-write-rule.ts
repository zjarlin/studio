/**
 * 契约写侧的**业务规则贡献点**。
 *
 * ## 为什么需要它（这是「不写一行代码就有 CRUD」这句话的边界）
 *
 * 三层判据已经能覆盖 18 个模型里的 16 个：
 *
 * | 层 | 判据 | 例子 |
 * | --- | --- | --- |
 * | 反序列化 | Jackson 的宽松强转（`"1"` → `1`、`1.0` → `1`、越界抛） | `legacyBody*` 一族 |
 * | 契约校验 | `required` / `createWritable` / `updateWritable` | `字段 configuration 不能为空` |
 * | 库约束 | `NOT NULL` / 唯一索引 / 外键 | 撞主键时的 500 |
 *
 * 而 JVM 上还有**第四层**：每个模型的 `CrudMutationSpi` 实现。它在
 * `PersistentCrudOperations` 的 `beforeCreate` / `beforeUpsert` / `beforeUpdate`
 * 三处被调用，做的是「契约说不出来、库也不管」的业务判断：
 *
 * ```kotlin
 * // IotDriverBindingMutationImpl（jar 里反编译出来的全部逻辑）
 * override fun beforeCreate(entity: IotDriverBinding) = validate(entity)
 * override fun beforeUpdate(entity: IotDriverBinding) = validate(entity)
 * private fun validate(entity: IotDriverBinding) {
 *     bindingValidator.validate(entity.capabilityKey, entity.capabilityVersion, entity.configuration, binding = false)
 *     pollingValidator.validate(entity)
 * }
 * ```
 *
 * 这类判断**不能**塞进契约：`capabilityKey` 指向的能力清单是本进程的静态资源
 * （`DriverCatalog`），不是库里的表；`configuration` 的 schema 由能力自带
 * （`configSchema`），同一个列在不同 `capabilityKey` 下要求不同的必填项。
 * 把这种东西写进 `contract-spec.ts` 的 `requireBusinessRules()` 会让契约包
 * 认识「驱动能力」这个业务概念 —— 那是依赖方向反了。
 *
 * ## 判据：按 `modelCode` 匹配，按阶段分派
 *
 * 一个贡献点声明**它管哪个模型**（`models`），然后实现三个可选方法。本包在
 * 每条写路径的固定位置调用它们：
 *
 * | 调用点 | 时机 | JVM 对应 |
 * | --- | --- | --- |
 * | {@link ContractWriteRule.beforeWrite} | 契约校验**之后**、写库**之前** | `beforeCreate` / `beforeUpsert` / `beforeUpdate` |
 * | {@link ContractWriteRule.afterWrite} | `create` / `upsert` / `update` 的写事务**内** | `afterCreate` / `afterUpsert` / `afterUpdate` |
 *
 * 顺序不能换：JVM 的 `create()` 是
 * `withWriteContext → prepareCreate → keyUniqueValidator → beforeCreate → save`，
 * 而契约校验（`MetadataValidatedCrudMutationImpl` 做的事）在**更外层**的
 * `CrudController` 里，也就是在 `mutationSpi` 之前。实测支持这一条：
 *
 * ```
 * POST /iot/driver-binding/create {"ownerNodeId":"5","capabilityKey":"MODULE_TCP"}
 *   → 400 字段 configuration 不能为空      ← 契约先判
 * POST ... {"ownerNodeId":"5","capabilityKey":"MODULE_TCP","configuration":{}}
 *   → 400 配置.host 不能为空；…            ← 业务层才轮到
 * ```
 *
 * ## 为什么 `beforeWrite` 收到的是**合并后的整行**，不是请求体
 *
 * JVM 的 `beforeUpdate(entity)` 拿到的是 Jimmer 的 Draft：它已经做过
 * `sqlClient.findById(id)` 的预取，于是「没提交的列」在实体上**是库里的现值**。
 * 这就是为什么 `PUT /update {"id":X}` （只给 id）在 JVM 上是 **500**
 * （`UnloadedException: capabilityKey is unloaded`）而不是 200 —— 预取只取了
 * 主键，别的属性没被加载，业务层一读就炸。
 *
 * TS 侧不复制那个 500（那是缺陷），而是把**合并后的整行**交给规则：`undefined`
 * 表示「这一列不在本次写入里」。规则可以选择「拿库里的值继续判」或者
 * 「这一位没提交就跳过」—— 两种都是合法语义，由规则自己决定，因为这正是
 * 「业务判断」而不是「框架判断」。
 */
import { Contribution } from '@zjarlin/cordis-ext/backend'

/**
 * 写入阶段。
 *
 * 与 `CrudMutationSpi` 的三对方法一一对应：`create` → `beforeCreate`、
 * `upsert` → `beforeUpsert`、`update` → `beforeUpdate`。三者**不合并**成一个
 * `write`：`upsert` 的语义是「有 id 就 PATCH、没有就 INSERT」，而 JVM 上它走的是
 * `beforeUpsert`（不是 create + update 各一次），所以规则需要知道这一次是哪种。
 */
export type ContractWritePhase = 'create' | 'upsert' | 'update'

/**
 * 规则看到的行。
 *
 * 键是**模型属性名**（驼峰），值与写库时的形状一致（`id` / `tenantId` /
 * `ownerNodeId` 是十进制字符串，`configuration` 是 JSON **原文**，时间戳是
 * `yyyy-MM-dd HH:mm:ss`）。选这个形状而不是「请求体原文」的理由：规则要判的是
 * 「这一行**将要**长什么样」，而合并、强转、拦截器都已经在它之前跑完了。
 *
 * `undefined` = 「这一列不在本次写入里」。它在 `create` 上意味着「没有提交」，
 * 在 `update` 上意味着「不动这一列」—— 两者对规则的含义相同（不改就沿用库里的）。
 */
export type ContractWriteValues = ReadonlyMap<string, unknown>

/**
 * 一条写侧业务规则。
 *
 * ## 三个实现约定
 *
 * 1. **`models` 非空**：一个什么都不管的贡献点是配置错误，不是「默认放行」。
 * 2. **`id` 唯一**：同一 token 内重复 `contribute()` 立刻抛（`Contribution` 的约定），
 *    静态 `@Single` 那侧要自己保证。
 * 3. **抛错即 400**：规则用 `platformError('validation', …)` 抛，文案直接进
 *    `{"code":400,"msg":"…"}`。JVM 的 `ValidationException` 与此同形。
 *
 * ## `afterWrite` 为什么不是必需的
 *
 * 18 个模型里没有一个用 `afterCreate` / `afterUpsert` / `afterUpdate` 做事
 * （`CrudMutationSpi` 的那三个默认空实现就是证据）。留一个可选钩子是因为
 * 「写完之后要推一次缓存」这类需求迟早会出现，而到那时加钩子比加第二个
 * 贡献点 token 便宜。
 */
export abstract class ContractWriteRule extends Contribution {
  /** 本规则管哪些模型的写侧（契约 `modelCode`，如 `iotDriverBinding`）。 */
  abstract readonly models: readonly string[]

  /**
   * 写库之前。抛 `platformError('validation', …)` 即 400。
   *
   * `values` 是**合并后的整行**（见 {@link ContractWriteValues} 的说明），
   * 调用方已经做完：强转 → 契约校验 → 拦截器（id / 时间戳 / auditor / 租户 / deleted）。
   */
  beforeWrite?(phase: ContractWritePhase, values: ContractWriteValues): void | Promise<void>

  /**
   * 写入之后。
   *
   * `create` / `upsert` / `update` 与批量导入都在各自的写事务内调用。异常会回滚
   * 本次写入的主行、关联边以及批量导入的整批数据。
   */
  afterWrite?(phase: ContractWritePhase, values: ContractWriteValues): void | Promise<void>

  /**
   * 逻辑删除之前，收到**本次真的要删的那批 id**（已剔掉不可见的行）。
   *
   * 与 `beforeWrite` 分开而不是加一个 `phase: 'delete'`：JVM 的
   * `beforeDelete(ids: List<Long>)` 收到的是**一批 id**，不是一个实体 ——
   * 它服务的判据是「这批 id 里有没有不能删的」，形状与「这一行将要长什么样」不同。
   * 合成一个签名会让实现方在两处各写一半的 `if (phase === 'delete')`。
   */
  beforeDelete?(ids: readonly string[]): void | Promise<void>

  /** 逻辑删除之后，仍在删除事务内。抛错会回滚本次删除。 */
  afterDelete?(ids: readonly string[]): void | Promise<void>
}
