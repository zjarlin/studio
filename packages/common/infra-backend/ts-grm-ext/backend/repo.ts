/**
 * `repoOf(manager, entityName)` —— TypeORM `Repository` 在本仓用到的那一小片。
 *
 * ## 只实现 4 个方法，而且是**故意的**
 *
 * 全部调用点里，`Repository` 上出现的只有四种形状：
 *
 * | 调用 | 处数 | 落点 |
 * | --- | --- | --- |
 * | `.createQueryBuilder(alias?)` | 6 | {@link LegacyRepo.createQueryBuilder} |
 * | `.insert(values)` | 13 | {@link LegacyRepo.insert} |
 * | `.update(criteria, patch)` | 3 | {@link LegacyRepo.update} |
 * | `.delete(criteria)` | 5 | {@link LegacyRepo.delete} |
 *
 * `save()` / `find()` / `findOne()` / `count()` 一个都没出现 —— 那些是「ORM 真的在
 * 干 ORM 的事」的入口，而待迁移的代码从头到尾都是「拼一条 SQL」。所以这里不实现
 * 它们：**拿不到比拿到一个半成品好**。将来要做「真 ORM 写」时应当走 `ts-grm` 的
 * `saveModel*`，而不是给这里补方法。
 *
 * ## `criteria` 的两种形状
 *
 * `update({ id }, patch)` / `delete({ id: In(ids) })` —— 只有等值与 `IN`。
 * 见 `builder.ts` 的 `criteriaOf()`。
 */
import type { LegacyManager } from './manager.ts'
import {
  insertRow,
  LegacyQueryBuilder,
  writeWithCriteria,
  type WriteOutcome,
} from './builder.ts'

/** `Repository<Entity>` 的替身。 */
export class LegacyRepo {
  constructor(
    private readonly manager: LegacyManager,
    private readonly entityName: string,
  ) {}

  /**
   * `createQueryBuilder(alias?)`：别名可省（写侧的三处 `createQueryBuilder()` 都不带）。
   *
   * 不带别名时不会生成别名映射 —— 那些调用点紧接着就 `.update()` / `.delete()`，
   * 语句里用的是裸列名，走 `translateBare()` 已经足够。
   */
  createQueryBuilder(alias?: string): LegacyQueryBuilder {
    return new LegacyQueryBuilder(this.manager.ctx, this.entityName, alias)
  }

  async insert(values: Readonly<Record<string, unknown>>): Promise<WriteOutcome> {
    return await insertRow(this.manager.ctx, this.entityName, values)
  }

  async update(
    criteria: Readonly<Record<string, unknown>>,
    patch: Readonly<Record<string, unknown>>,
  ): Promise<WriteOutcome> {
    return await writeWithCriteria(this.manager.ctx, this.entityName, 'update', criteria, patch)
  }

  async delete(criteria: Readonly<Record<string, unknown>>): Promise<WriteOutcome> {
    return await writeWithCriteria(this.manager.ctx, this.entityName, 'delete', criteria)
  }
}

/**
 * 取仓库。
 *
 * 与 TypeORM 的同名函数签名对齐（`repoOf(manager, target)`），只是 `target` 从
 * 「实体类 / `EntitySchema` / 元数据名」收成**元数据名**：本仓的调用点写的全是
 * 字符串常量（`'IotNode'`、`'BaseNodeRelation'`），没有一个传过类或 schema。
 */
export function repoOf(manager: LegacyManager, entityName: string): LegacyRepo {
  return new LegacyRepo(manager, entityName)
}
