import { columnNameOf, descriptorOf, type EntityDefinition, type EntityDescriptor } from "./define.ts"
import { allTraits, type ColumnSpec } from "./traits.ts"

/**
 * 实体声明（`EntityDefinition`）→ **ts-grm 的纯数据模型描述**（`GrmModelDescriptor`）。
 *
 * ## 这一层解决什么
 *
 * 本仓已有 17 张系统域表 + 2 张租户表 + SCADA 四张表的实体声明。
 * 换 ORM 时若按「每张表手写一个 `model(...)` + 一个 class」迁，那批声明要逐字重抄
 * 一遍 —— 抄错一列不会报错，只会让某个端点在真库上静默少一个字段。
 *
 * 所以这里把**同一条声明来源**再投影一次：`EntityDefinition`（展开的纯数据字面量）
 * → `EntityDescriptor`（折叠的、trait 按 code 记）→ `GrmModelDescriptor`（本文件）。
 * 三份形态里只有第一份是手写的，后两份都是推导出来的。
 *
 * ## 为什么输出是「纯数据」而不是 `@ts-grm/core` 的 `AnyModel`
 *
 * 一旦在这里 `import { model } from "@ts-grm/core"`，`@zjarlin/entity-model` 就
 * 同时依赖 TypeORM 与 ts-grm —— 迁移完成后还得记得把 TypeORM 那一半删掉，
 * 而「忘了删」的表现是包体翻倍而不是报错。输出纯数据则相反：调用方（`tgm-ext`
 * 的 `modelOfDescriptor`）自己决定用哪个库去消费它，本包不背这个选择。
 *
 * 这是「**按形状交付，不按包交付**」：`GrmModelDescriptor` 与 `tgm-ext` 的 `ModelDescriptor` 结构逐字相同，
 * 所以两者之间不需要任何适配代码，也不需要实体包依赖 db 包（那是反向依赖）。
 *
 * ## trait 展开成什么
 *
 * `EntityDescriptor` 把公共列折叠成 `traits: ["id","createTime",…]`，只把**自有列**
 * 留在 `columns` 里。ts-grm 没有 trait 的概念，所以这里按 {@link allTraits} 把
 * trait 的列**展开回** `columns`（顺序：先 trait 声明序，再自有列 —— 与
 * `defineEntity` 的展开顺序一致，因此「哪一列先声明」两边同源）。
 *
 * 展开是**纯数据**操作：`ColumnTrait.columns` 里的 `ColumnSpec` 本来就是字面量
 * （`default` 只允许 `string | number | boolean`，类型里没有函数位），所以不需要
 * 求值任何表达式。
 */
export interface GrmModelDescriptor {
  /** 模型名（与 `EntityDefinition.name` 一致，错误文案里报的就是它）。 */
  readonly name: string
  /** 表名。 */
  readonly tableName: string
  /** 属性名 → 列声明，**已展开 trait**。 */
  readonly columns: Readonly<Record<string, GrmDescriptorColumn>>
}

/**
 * 一列的声明。
 *
 * 键集合与字段名逐字对齐 `@zjarlin/tgm-ext` 的 `DescriptorColumn`：两个包各自声明
 * 自己的形状，靠**结构**匹配而不是靠互相 import。改一处名字会让另一处的赋值报
 * TS2322，而不会静默少一列。
 */
export interface GrmDescriptorColumn {
  readonly type: "bigint" | "varchar" | "integer" | "boolean" | "simple-json" | "double precision"
  /** 库里的列名（不是属性名）。 */
  readonly name: string
  readonly nullable?: boolean
  readonly primary?: boolean
  readonly default?: string | number | boolean
  /** 读侧当文本取（`cast(<列> as text)`）。逐字对齐 `tgm-ext` 的同名位。 */
  readonly readAs?: "text"
}

/**
 * 一份 `EntityDefinition` → `GrmModelDescriptor`。
 *
 * 走 `descriptorOf()` 而不是直接读 `definition.columns`：那一步已经处理了
 * 「trait 列被手写拆开」的反推边界，并把列选项逐键收了可表达的五个
 * （`transformer` / `select` 这类无法表达的选项在那里就抛错）。两条推导链
 * 只留一条，不然「哪条算得对」会变成要对着代码猜的问题。
 */
export function grmModelOf(definition: EntityDefinition): GrmModelDescriptor {
  return grmModelOfDescriptor(descriptorOf(definition))
}

/** 一份 `EntityDescriptor` → `GrmModelDescriptor`。 */
export function grmModelOfDescriptor(descriptor: EntityDescriptor): GrmModelDescriptor {
  // 列序：先按 `descriptor.traits` 的声明序展开 trait 列，再拼自有列 —— 与
  // `defineEntity` 的展开顺序一致。这不只是「读起来顺」：列序会进 ts-grm 的元数据，
  // 决定 `INSERT` 的列序，也就是迁移对拍时的字节序。
  const traitColumns = new Map<string, ColumnSpec>()
  for (const code of descriptor.traits) {
    const trait = allTraits().find((candidate) => candidate.code === code)
    if (trait === undefined) {
      throw new Error(`entity-model: ${descriptor.name} 引用了未登记的 trait "${code}"`)
    }
    for (const [prop, spec] of Object.entries(trait.columns)) {
      if (traitColumns.has(prop)) {
        // 两个 trait 撞同一列在 `defineEntity` 里已经抛过一次；这里再抛是因为
        // 调用方也可能绕过 `defineEntity` 直接构造 descriptor。
        throw new Error(
          `entity-model: ${descriptor.name} 的列 ${prop} 被多个 trait 声明，展开后会静默覆盖其中一份`,
        )
      }
      traitColumns.set(prop, spec)
    }
  }
  const columns: Record<string, GrmDescriptorColumn> = {}
  for (const [prop, spec] of traitColumns) {
    columns[prop] = columnOf(prop, spec)
  }
  for (const [prop, spec] of Object.entries(descriptor.columns)) {
    if (prop in columns) {
      throw new Error(
        `entity-model: ${descriptor.name} 的自有列 ${prop} 与 trait 列重名，展开后会静默覆盖其中一份`,
      )
    }
    columns[prop] = columnOf(prop, spec)
  }

  return { name: descriptor.name, tableName: descriptor.tableName, columns }
}

/** 一批 `EntityDefinition` → 描述符清单。 */
export function grmModelsOf(
  definitions: readonly EntityDefinition[],
): readonly GrmModelDescriptor[] {
  return definitions.map((definition) => grmModelOf(definition))
}

/**
 * `ColumnSpec` → `GrmDescriptorColumn`。
 *
 * 列名回落规则与 {@link defineEntity} **逐字相同**（`spec.name ?? columnNameOf(prop)`）。
 *
 * 为什么必须在这里回落而不是依赖「descriptor 里已经有名字」：`EntityDescriptor`
 * 里**自有列**的 `name` 由 `descriptorOf` 从 `EntityDefinition` 反推，确实一定有值；
 * 但**trait 列**是从 `ColumnTrait.columns` 直接取的原始 `ColumnSpec`，那里 `name`
 * 是**省略**的（trait 的列名本来就该由规则算）。少了这条回落，
 * 实测会得到 `entity-model: 列 id 没有列名`（trait 的第一列就炸）。
 */
function columnOf(prop: string, spec: ColumnSpec): GrmDescriptorColumn {
  return {
    type: spec.type,
    name: spec.name ?? columnNameOf(prop),
    ...(spec.nullable === true ? { nullable: true } : {}),
    ...(spec.primary === true ? { primary: true } : {}),
    ...(spec.default === undefined ? {} : { default: spec.default }),
    ...(spec.readAs === undefined ? {} : { readAs: spec.readAs }),
  }
}
