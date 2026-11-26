import type { EntityDefinition } from './define.ts'

/**
 * 「一个包贡献了哪些实体表」的**注入契约**。
 *
 * ## 为什么用 DI，而不是让宿主读一个手抄/生成的数组
 *
 * 实体清单原先由 `backend-ts/scripts/bundle-entities.ts` 扫 `package.json` 的直接依赖、
 * 生成 `entities.generated.ts` 再拼数组。那一步只解决了「不手抄」，没有解决**装载**：
 * 数组是纯数据，谁 import 谁才有；而「装了包就该有这张表」这件事仍要靠 import 顺序
 * 与一个生成物同时成立。漏掉一处的症状是那张表的端点全部 500（`grm-db: 没有名为
 * "X" 的模型`），堆栈里却没有任何一行指向清单。
 *
 * 改成贡献点之后，两件事合成一件：
 *
 * ```ts
 * @Single(EntityContribution)
 * export class IotDeviceEntities extends EntityContribution {
 *   readonly id = '@zjarlin/iot-device-ui'
 *   readonly entities = IOT_DEVICE_ENTITIES
 * }
 * ```
 *
 * 宿主（以及迁移 CLI）只问容器「有哪些实体贡献」——`getAll(EntityContribution)`。
 * 与 `ApiController` 是同一套判据：**谁 `@Single` 谁就在里面**，装包即生效，
 * 宿主不认识任何功能包名。
 *
 * ## 为什么这个抽象类不依赖 cordis-ext
 *
 * 本包是「实体声明唯一真相」，被 `grm-db` / `ts-grm-ext` / 每个业务后端依赖，
 * 而它们里有一部分刻意不依赖 DI（`grm-db` 要能进浏览器产物）。契约用纯抽象类声明，
 * 装饰器 `@Single(...)` 由**贡献方**从 `@zjarlin/cordis-ext/backend` 取 —— 于是
 * 「实体长什么样」与「用哪个容器装」是两件可以分开演进的事。
 *
 * `getAll` 要求 token 是**抽象类**而不是 `interface`：后者编译后被擦除，
 * `@Single(Token)` 会在求值期抛 `ReferenceError`（`ApiController` 踩过同一条）。
 */
export abstract class EntityContribution {
  /**
   * 该贡献的稳定身份，用于去重与诊断。
   *
   * 约定用**包名**：`@zjarlin/iot-device-ui`。这样「哪张表来自哪个包」在错误文案
   * 与用例断言里直接可读，不需要再维护一张包名 → 类名的映射。
   */
  abstract readonly id: string

  /** 该包贡献的全部实体声明（纯数据，`EntityDefinition`）。 */
  abstract readonly entities: readonly EntityDefinition[]

  /**
   * 装载顺序，升序。
   *
   * 显式标注 `number`：写成 `readonly order = 0` 会被推断成字面量类型 `0`，
   * 子类 `override readonly order = 100` 直接 TS2416。
   *
   * 顺序只在**两个包声明了同一张表**时才有意义（后到的覆盖，与
   * `grm-db.registerModels()` 的语义一致），缺省 `0` 已经够用；提供它是为了让
   * 「某个包必须最后覆盖」这件事可以被显式表达，而不是靠 import 顺序。
   */
  readonly order: number = 0
}

/**
 * 按 `order` 升序、同 `order` 保持容器原序地摊平全部实体。
 *
 * 去重判据是**实体名**而不是 `id`：同一张表被两个包各声明一次时，后到的那份赢 ——
 * 与 `grm-db.registerModels()` / `ts-grm-ext.useEntityShapes()` 的既有语义一致，
 * 三处不该有三种规则。
 */
export function entitiesOfContributions(
  contributions: Iterable<EntityContribution>,
): readonly EntityDefinition[] {
  const ordered = [...contributions].sort((left, right) => left.order - right.order)
  const byName = new Map<string, EntityDefinition>()
  for (const contribution of ordered) {
    for (const entity of contribution.entities) byName.set(entity.name, entity)
  }
  return [...byName.values()]
}

/** 贡献了实体的包名（诊断 / 用例断言用），按装载顺序。 */
export function contributionIdsOf(
  contributions: Iterable<EntityContribution>,
): readonly string[] {
  return [...contributions]
    .sort((left, right) => left.order - right.order)
    .map((contribution) => contribution.id)
}

/**
 * 从**装饰器注册表**里取出所有实体贡献实例 —— 没有 Cordis 容器时的那条路。
 *
 * ## 为什么需要它
 *
 * 运行时装配走 `root.di.getAll(EntityContribution)`，而 `ts-grm-migrate` 这类独立 CLI
 * 进程不建 App、不连库、也没有 Cordis 根：它只需要「这个应用有哪些表」。若那条路另
 * 维护一份数组，就回到了「清单有两份、漏改一份静默 500」的老问题。
 *
 * 所以两条路都从**同一批类**出：模块求值后，`@Single(EntityContribution)` 会把类登记进
 * `decoratedProviders()`；这里按原型判定挑出贡献类并实例化。贡献类必须无构造参数
 * （它们只持有一份 `readonly entities` 字面量），带参数的会在下面响亮失败而不是被
 * `new` 出一个依赖全 `undefined` 的实例 —— 那种失败要到「某张表列全空」时才显形。
 *
 * ## 为什么用 `prototype instanceof` 而不是 `Symbol.hasInstance`
 *
 * `EntityContribution` 是普通抽象类，`instanceof` 判的是原型链 —— 这正是「这个类
 * 是不是贡献点」的准确判据。类名或 `id` 前缀都不可靠：两者都能被改，而原型链是
 * TypeScript 在 `extends` 那一刻定死的。
 */
export function entityContributionsFromProviders(
  providers: Iterable<{ readonly implementation: Function }>,
): readonly EntityContribution[] {
  const contributions: EntityContribution[] = []
  for (const { implementation } of providers) {
    if (implementation === (EntityContribution as unknown as Function)) continue
    if (!(implementation.prototype instanceof EntityContribution)) continue
    const ctor = implementation as new () => EntityContribution
    if (ctor.length > 0) {
      throw new Error(
        `实体贡献类 ${implementation.name} 带构造参数（length=${ctor.length}）：`
        + '贡献点只承载一份纯数据字面量，需要注入的依赖请留在服务里。',
      )
    }
    contributions.push(new ctor())
  }
  return contributions
}
