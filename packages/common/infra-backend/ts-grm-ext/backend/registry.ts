/**
 * 实体形状的**本地登记表** —— 与 `grm-db` 的模型注册表并行，但不是第二套真相。
 *
 * ## 它解决的问题
 *
 * 垫片要把 `c.componentKey` 翻成 `c.component_key`，而这件事只有「这张表有哪些列」
 * 能回答。回答有三个来源，可靠性递减：
 *
 * 1. `grm-db` 的已注册描述符（`descriptorOfModelNamed()`）—— 装配完成后一定在；
 * 2. **本登记表** —— `@zjarlin/entity-model` 的声明（`EntityDefinition`）。装配前的
 *    单元测试、只 import 了功能包的脚本、`ts-grm-migrate` 的 CLI 进程都属于这一档；
 * 3. `columnNameOf()` 的驼峰→蛇形推导 —— 只对「属性名恰好能推出列名」成立。
 *
 * 三档都指向同一份声明，所以「在哪个档」不影响翻译结果。之所以需要第 2 档：
 * `grm-db` 的模型注册是**进程级全局**的（`@ts-grm/core` 的 `ALL_MODEL_MAP`），
 * 只有装过 `Db` 服务并 `registerModels()` 之后才可查。而功能包的 Service 在单测里
 * 会被直接 `new` 出来 —— 那时若只认第 1 档，`updateTime` 就会被当成本身（列名
 * 一样，看不出来），而 `componentKey` 会被原样落进 SQL，症状是 `no such column`。
 *
 * ## 为什么不干脆让功能包 import `entity-model`
 *
 * 依赖方向。`grm-db` 刻意不认识业务实体，功能包刻意不认识表声明（装配层的事）。
 * 垫片是**两边都不属于**的临时层，所以登记动作由**装配处**发起：
 *
 * ```ts
 * // backend-ts/src/app/model-registry.ts
 * useEntityShapes(SYSTEM_ENTITIES)          // 声明进垫片
 * splitModelsOfDescriptors(descriptors)     // 声明进 ts-grm
 * ```
 *
 * 将来做「自动扫描 `@Entity`」时，扫描结果只要多调一次 `useEntityShapes()` 即可，
 * `shapeOf()` 不用改。
 */
import type { EntityDefinition } from '@zjarlin/entity-model/backend'
import { columnNameOf } from '@zjarlin/entity-model/backend'
import type { EntityShape } from './entity.ts'

const SHAPES = new Map<string, EntityShape>()

/**
 * 登记一批实体声明。
 *
 * 幂等：同名重复登记以**后到的**为准（与 `grm-db.registerModels()` 的语义一致 ——
 * 都是「同一张表的又一份声明」），但这里不校验两份是否等价：`entity-model` 的
 * 声明是纯数据，`defineEntity()` 已经在构造期挡掉了重复列。
 */
export function useEntityShapes(definitions: readonly EntityDefinition[]): () => void {
  const previous: EntityShape[] = []
  for (const definition of definitions) {
    const existing = SHAPES.get(definition.name)
    if (existing !== undefined) previous.push(existing)
    SHAPES.set(definition.name, {
      name: definition.name,
      tableName: definition.tableName,
      columns: Object.fromEntries(
        Object.entries(definition.columns).map(([prop, column]) => [prop, column.name]),
      ),
    })
  }
  return () => {
    // 撤销：有旧值的还原，没旧值的删掉。与 Cordis 的 effect 回收同语义。
    for (const definition of definitions) {
      const old = previous.find((item) => item.name === definition.name)
      if (old === undefined) SHAPES.delete(definition.name)
      else SHAPES.set(definition.name, old)
    }
  }
}

/** 本地登记的形状；没有则 `undefined`。 */
export function registeredShapeOf(entityName: string): EntityShape | undefined {
  return SHAPES.get(entityName)
}

/** 已登记的名字（诊断用）。 */
export function registeredEntityNames(): string[] {
  return [...SHAPES.keys()].sort()
}

/**
 * 只存在于本登记表、没有走 `grm-db` 的实体形状。
 *
 * `translateBare()` 用它建「属性名 → 列名」的判定表：那里需要的不是「某个实体有
 * 哪些列」，而是**全部已知属性**，因为 `update()` / `delete()` 之后的语句没有别名。
 */
export function fallbackShapeOf(entityName: string): EntityShape {
  return SHAPES.get(entityName) ?? {
    name: entityName,
    tableName: columnNameOf(entityName),
    columns: {},
  }
}
