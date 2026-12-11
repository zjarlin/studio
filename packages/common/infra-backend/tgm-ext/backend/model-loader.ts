import {
  model,
  prop,
  ScalarProvider,
  ScalarType,
  type AnyModel,
} from '@ts-grm/core'
import { z } from 'zod'
import { applyPatches } from 'ts-grm-patches'
import {
  descriptorOfModelNamed,
  registerDescriptors,
  type DescriptorColumn,
  type DescriptorColumnType,
  type ModelDescriptor,
} from './model.ts'
import { snakeCase } from './naming.ts'

/**
 * **从元数据反序列化 ts-grm 模型** —— 让模型来自数据库 / JSON 配置，而不是手写 `model()`。
 *
 * ## 能做什么
 *
 * ```ts
 * const specs = modelSpecsFromJson(json)          // 纯数据，可存库、可走 HTTP
 * const models = buildModelsFromSpecs(specs)      // ts-grm 模型，与手写等价
 * ```
 *
 * 等价性由 `tests/model-loader.test.ts` 的对拍守着：同一张表，手写 `model()` 与
 * 元数据建出的模型，`createSchema()` 的 DDL **逐字相同**。
 *
 * ## 为什么是「prop 调用链」而不是 `ModelDescriptor`
 *
 * 本包已有的 `ModelDescriptor`（见 `model.ts`）只有 6 个列类型词
 * （`bigint` / `integer` / `varchar` / `boolean` / `simple-json` / `double precision`），
 * 而且**没有任何关系位**。用它反序列化会丢两类信息：
 *
 * | 丢什么 | 后果 |
 * | --- | --- |
 * | `prop.num(10, 2)`（精度/标度） | 只能表达成 `double precision`，与库里的 `numeric(10,2)` 永久不一致 |
 * | `prop.str(50)` 的真实长度 | 只能写死 255（`model.ts` 的 `basePropOf()` 就是那 么做的） |
 * | `m2o` / `o2m` / `o2o` | 外键与反向集合全部消失，`createSchema()` 少一半语句 |
 * | 可空布尔要用 `ScalarProvider` | `prop.bool().nullable()` 把 `null` 读成 `true`（`model.ts` 有实测记录） |
 *
 * 所以本文件的序列化格式**就是 prop 的构造参数**，一对一直译：
 *
 * ```json
 * { "p": "num", "precision": 10, "scale": 2 }
 * ```
 *
 * 而不是「先压成中立类型、再翻译回去」—— 那条路每加一种类型就要改两处，而两处
 * 迟早不一致，症状是「元数据建的表与手写模型建的表差一个类型」。
 *
 * ## 硬约束（都是实测撞出来的，不是设计洁癖）
 *
 * 1. **属性名必须是 camelCase，且不是 DSL 保留字**。`prop` 名会直接参与
 *    `dto.view` 的映射键与查询 DSL（`c.join` / `c.fetch` / `c.as` / `c.is` / `c.match`
 *    在 `@ts-grm/core` 里已经是方法名）。撞上之后的症状是「视图里取不到这一列」而
 *    不报错。
 * 2. **外键列不能同时声明为普通列**。写了 `m2o store` 又写 `storeId`，ts-grm 在
 *    resolve 期抛 `The association "X.store" has foreign key … you cannot define
 *    "storeId" manually`。外键列由关联自动生成。
 * 3. **关联的目标模型必须先建出来**。`prop.m2o(target)` 收的是**模型实例**，
 *    不是名字 —— 所以本模块内部先建全部模型、后让 prop 求值（类字段在 resolve 期
 *    才构造，见 `buildModelsFromSpecs()` 的两阶段）。
 * 4. **`prop.m2o(() => target)` 只能用于自关联**。普通关系传 lambda 会抛
 *    `Lambda argument can only be used for recursive assocaitions`（上游原话，拼写如此）。
 * 5. **同名模型只建一次**。`@ts-grm/core` 的 `ALL_MODEL_MAP` 是进程级的，
 *    重名抛 `Duplicate models with same name`，且**没有删除入口**。所以本模块
 *    自带一层 `BUILT` 缓存：同一份 spec 反复 `buildModelsFromSpecs()` 返回同一批实例。
 *    **改结构要重启进程** —— 这条不是本模块的限制，是 ts-grm 的限制。
 *
 * ## 与 `modelOfDescriptor()` 的关系
 *
 * 两者都产出 `AnyModel`，但服务不同来源：
 *
 * | 入口 | 输入 | 用在哪 |
 * | --- | --- | --- |
 * | `modelOfDescriptor()` | 本仓 `entity-model` 的描述符（代码里写死的 129 张表） | 静态实体 |
 * | `buildModelsFromSpecs()` | 元数据（可来自库、来自 JSON、来自另一个进程） | 运行期加载 / 低代码 / 迁移对拍 |
 *
 * 两者共用 `BUILT_MODELS` 那套「同名复用」的理由，但**缓存是分开的**。不过元数据
 * 建出的模型**也会派生一份描述符并登记**（见 {@link descriptorsOfSpecs}）：
 * 没有描述符时，`db.queries()` / `db.view()` / `db.pages()` 这些按模型名工作的端口
 * 会报「没有对应的描述符」，而裸 `client().createQuery()` 的 map 投影又不会对
 * `bigint` 做 `cast(… as text)`（19 位编号被舍入）。派生描述符之后，反序列化出来的
 * 模型与静态实体走**同一组**读写端口。
 *
 * 登记是**只补不覆盖**：同名描述符已经存在（例如复合主键表只登记了描述符）时保留
 * 原来那份 —— 静态描述符里的列名覆盖与 `readAs` 是元数据表达不了的事实。
 */

// ---- 元数据格式 -------------------------------------------------------------

/**
 * 标量属性的序列化形式。
 *
 * 每个变体对应**一个** `prop.*` 工厂调用，参数一一对应。没有「默认值填充」：
 * 元数据里写什么就是什么，缺参数直接报错（不做「猜 255」这种补救，那会让
 * 「元数据写漏了」变成「DDL 里多了一个不相干的长度」）。
 */
export type ScalarSpec =
  | { readonly p: 'i8' | 'i16' | 'i32' | 'i64' | 'f32' | 'f64' | 'bool' | 'dt' | 'text' }
  | { readonly p: 'str'; readonly length: number }
  | { readonly p: 'num'; readonly precision: number; readonly scale: number }
  /**
   * 可空布尔 —— **必须**走 `ScalarProvider`，不能用 `prop.bool().nullable()`。
   *
   * `@ts-grm/sql` 的 `DataRowReader.get()` 对 `explicitDataType: BOOL` 一律调
   * `toBoolean()`，而那个函数没有 `null` 分支：`null != '0'` 为真，于是 `null`
   * 读成 `true`。`prop.scalar(...)` 不设 `explicitDataType`，走「原值直出」。
   *
   * 之所以单列成一个变体而不是给 `bool` 加 `nullable: true`：这两条在 ts-grm 里
   * 是**不同的机制**（`explicitDataType` 有无），写成一个字段会诱使实现走
   * `prop.bool().nullable()` —— 那条路是错的，而且错得静默（读出来的值看着像真的）。
   */
  | { readonly p: 'bool-nullable' };

/** 普通列（含 `id`）。`nullable` 省略 = `NOT NULL`，与 SQL DDL 同一口径。 */
export interface ColumnSpec {
  /** **属性名**（camelCase，进查询 DSL 与视图键）。列名由命名策略/覆盖表翻译。 */
  readonly property: string;
  readonly column: ScalarSpec;
  /** 省略 = `NOT NULL`。带 `bool-nullable` 时这个字段必须是 `true`（见校验）。 */
  readonly nullable?: boolean;
  /** `bigint` 一律走 `.asString()`；省略 = `true`（本仓所有编号都是字符串）。 */
  readonly asString?: boolean;
}

/** 关联。与列的区别是「不产生 `prop` 标量、但可能产生列与外键」。 */
export type AssociationSpec =
  /**
   * 多对一 —— **在本表上产生外键列**（`store` → `store_id`）。
   *
   * 不要再声明 `storeId` 列（硬约束 2）。
   */
  | { readonly kind: 'm2o'; readonly property: string; readonly target: string; readonly nullable?: boolean }
  /**
   * 一对多 —— **纯逻辑，不产生任何列**。
   *
   * `mappedBy` 是目标模型上那个 `m2o` 的**属性名**，且那个 `m2o` 必须指回本模型
   * （否则 ts-grm 抛 `its target model is not this model`）。
   */
  | { readonly kind: 'o2m'; readonly property: string; readonly target: string; readonly mappedBy: string }
  /** 一对一 —— 本表持有外键，语义同 `m2o`（ts-grm 用它表达一对一）。 */
  | { readonly kind: 'o2o'; readonly property: string; readonly target: string; readonly nullable?: boolean };

/** 一张表的元数据。 */
export interface ModelSpec {
  /** 模型名（ts-grm 的进程级唯一键，也是错误文案里的名字）。 */
  readonly name: string;
  /** **物理表名**。省略 = 命名策略推导（`snakeCase(name)`），一般不省略。 */
  readonly tableName: string;
  /** 主键属性名。ts-grm 的 `model()` 只收一个，复合主键仍不支持（见 `model.ts` 文件头）。 */
  readonly idKey: string;
  readonly columns: ReadonlyArray<ColumnSpec>;
  readonly associations?: ReadonlyArray<AssociationSpec>;
}

// ---- 校验 -------------------------------------------------------------------

/**
 * 属性名不能与 `@ts-grm/core` 的 DSL 成员撞名。
 *
 * 这些名字在查询 DSL / `dto.view` 的上下文里已经是方法或保留键：写成属性之后
 * `Object.defineProperty` 会把模型实例上的同名成员**覆盖掉**，症状是「视图里
 * 取不到这一列」或「构建查询时报不是函数」，而堆栈落在 DSL 里、离声明很远。
 */
const RESERVED_PROPERTY_NAMES: ReadonlySet<string> = new Set([
  'join',
  'fetch',
  'as',
  'is',
  'match',
  'then',
  'constructor',
  '__proto__',
])

const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;

export class ModelSpecError extends Error {
  constructor(
    readonly model: string,
    message: string,
  ) {
    super(`tgm-ext: 模型 ${model} 的元数据不合法：${message}`);
    this.name = 'ModelSpecError';
  }
}

/**
 * 校验一份元数据，**一次报全**所有问题。
 *
 * 逐条抛错会让「改一处、再跑、再报下一处」循环很多轮，而元数据通常是整份生成的
 * （来自库里的一张表 / 一份 JSON），一次看全才能一次改对。
 */
export function validateModelSpecs(specs: ReadonlyArray<ModelSpec>): void {
  const problems: Array<{ readonly model: string; readonly message: string }> = [];
  const byName = new Map<string, ModelSpec>();
  for (const spec of specs) {
    if (byName.has(spec.name)) {
      problems.push({ model: spec.name, message: `模型名重复（进程级唯一，同名会抛 Duplicate models with same name）` });
      continue;
    }
    byName.set(spec.name, spec);
  }

  for (const spec of specs) {
    const fail = (message: string): void => {
      problems.push({ model: spec.name, message });
    };
    if (spec.tableName.trim() === '') fail('tableName 不能为空');
    if (!CAMEL_CASE.test(spec.idKey)) fail(`idKey "${spec.idKey}" 必须是 camelCase`);
    const properties = new Set<string>();
    for (const column of spec.columns) {
      if (!CAMEL_CASE.test(column.property)) {
        fail(`属性名 "${column.property}" 必须是 camelCase（小写开头、无下划线）`);
      }
      if (RESERVED_PROPERTY_NAMES.has(column.property)) {
        fail(`属性名 "${column.property}" 与 ts-grm 查询 DSL 的成员同名，会在视图/查询里被覆盖`);
      }
      if (properties.has(column.property)) fail(`属性名 "${column.property}" 重复`);
      properties.add(column.property);
      if (column.column.p === 'bool-nullable' && column.nullable !== true) {
        fail(`属性 "${column.property}" 用了 bool-nullable 但没声明 nullable: true —— 两者必须同时出现`);
      }
      if (column.column.p !== 'bool-nullable' && column.nullable === true && column.column.p === 'bool') {
        fail(
          `属性 "${column.property}" 是可空布尔，必须用 { p: 'bool-nullable' }；`
            + "prop.bool().nullable() 会把 null 读成 true（见 backend/model.ts 的 booleanPropOf 注释）",
        );
      }
      if (column.column.p === 'str' && !(Number.isInteger(column.column.length) && column.column.length > 0)) {
        fail(`属性 "${column.property}" 的 str.length 必须是正整数`);
      }
      if (
        column.column.p === 'num'
        && !(
          Number.isInteger(column.column.precision)
          && column.column.precision > 0
          && Number.isInteger(column.column.scale)
          && column.column.scale >= 0
          && column.column.scale <= column.column.precision
        )
      ) {
        fail(`属性 "${column.property}" 的 num.precision/scale 必须是 precision ≥ scale ≥ 0 的整数`);
      }
    }
    if (!properties.has(spec.idKey)) {
      fail(`idKey "${spec.idKey}" 不在 columns 里（主键必须是本表的一个属性）`);
    }
    const associationProperties = new Set<string>();
    for (const association of spec.associations ?? []) {
      if (!CAMEL_CASE.test(association.property)) {
        fail(`关联属性名 "${association.property}" 必须是 camelCase`);
      }
      if (RESERVED_PROPERTY_NAMES.has(association.property)) {
        fail(`关联属性名 "${association.property}" 与 ts-grm 查询 DSL 的成员同名`);
      }
      if (properties.has(association.property) || associationProperties.has(association.property)) {
        fail(`关联属性名 "${association.property}" 与列或另一个关联重名`);
      }
      associationProperties.add(association.property);
      const target = byName.get(association.target);
      if (target === undefined) {
        fail(`关联 "${association.property}" 的目标模型 "${association.target}" 不在本批元数据里`);
        continue;
      }
      if (association.kind === 'm2o' || association.kind === 'o2o') {
        // 硬约束 2：外键列由关联生成，手写同名列会被 ts-grm 拒绝。
        const implied = `${association.property}Id`;
        if (properties.has(implied)) {
          fail(
            `关联 "${association.property}" 会自动生成外键列，不能再声明属性 "${implied}"`
              + '（ts-grm 会抛 you cannot define "…Id" manually）',
          );
        }
        const targetKey = target.columns.find((column) => column.property === target.idKey);
        if (targetKey === undefined) {
          fail(`关联 "${association.property}" 的目标模型 "${association.target}" 没有 idKey 列`);
        }
      }
      if (association.kind === 'o2m') {
        const back = (target.associations ?? []).find(
          (candidate) => candidate.property === association.mappedBy,
        );
        if (back === undefined) {
          fail(
            `关联 "${association.property}" 的 mappedBy "${association.mappedBy}" 在模型 `
              + `"${association.target}" 上不存在`,
          );
        } else if (back.kind !== 'm2o' && back.kind !== 'o2o') {
          fail(`关联 "${association.property}" 的 mappedBy "${association.mappedBy}" 必须是 m2o / o2o`);
        } else if (back.target !== spec.name) {
          fail(
            `关联 "${association.property}" 的 mappedBy "${association.mappedBy}" 指向 `
              + `"${back.target}" 而不是 "${spec.name}"（ts-grm 会抛 its target model is not this model）`,
          );
        }
      }
    }
  }

  if (problems.length > 0) {
    const first = problems[0] as { readonly model: string; readonly message: string };
    const rest = problems.slice(1).map((problem) => `\n  - ${problem.model}: ${problem.message}`);
    throw new ModelSpecError(
      first.model,
      `${first.message}${rest.length > 0 ? `\n另有 ${rest.length} 处：${rest.join('')}` : ''}`,
    );
  }
}

// ---- 构造 -------------------------------------------------------------------

/** 已建成的模型，按规格**内容**缓存（同名不同结构不覆盖 —— 见下面的注释）。 */
const BUILT = new Map<string, AnyModel>();

/**
 * 元数据 → ts-grm 模型。
 *
 * ## 两阶段：先建全部模型，再让 prop 求值
 *
 * `prop.m2o(target)` 收的是**模型实例**，`prop.o2m(target).mappedBy('x')` 也是。
 * 所以关联的 prop 必须在目标模型**已经建出来之后**才能构造。而 ts-grm 的
 * `model(name, idKey, ctor)` 里，`ctor` 上的类字段是在 **resolve 期**（第一次
 * `createSchema()` / `EntityManager.entities()`）才求值的 —— 那时本函数早已返回、
 * 全部模型都在 `BUILT` 里。
 *
 * 于是实现是：`ctor` 内部**从 `built` 这个局部 Map 按名字取目标模型**。
 * 两阶段都满足：第一阶段填 Map（`model()` 调用），第二阶段 ctor 求值时 Map 已满。
 *
 * 不要把它改成「在 `model()` 之前就求值 prop」——`prop.m2o(undefined)` 会在
 * `model()` 里立刻抛 `The associated model must be specified`，而且那时还没有
 * 任何模型可指。
 *
 * ## 为什么不缓存「同名不同结构」
 *
 * 缓存键带上结构指纹：`name` 相同但列集合不同 = 调用方改了元数据，那是**重启**的
 * 信号，不是「就地热替换」。ts-grm 的 `ALL_MODEL_MAP` 没有删除入口，所以这时候
 * 唯一正确的行为是报错并说清「要重启」，而不是返回旧模型（旧模型会让新元数据静默
 * 无效 —— 最难查的一类）。见 {@link SpecChangedError}。
 */
export function buildModelsFromSpecs(specs: ReadonlyArray<ModelSpec>): ReadonlyArray<AnyModel> {
  validateModelSpecs(specs);
  const fingerprint = JSON.stringify(specs.map((spec) => [spec.name, spec]));
  const cached = BUILT.get(fingerprint);
  if (cached !== undefined) return specs.map((spec) => BUILT.get(spec.name) as AnyModel);

  // 同一批里可能有名字已经在 BUILT 里（上一次用别的指纹建的）——那是改结构，
  // 见上面注释：报错，不覆盖。
  const clashing = specs.filter((spec) => BUILT.has(spec.name));
  if (clashing.length > 0) {
    throw new SpecChangedError(clashing.map((spec) => spec.name));
  }

  const built = new Map<string, AnyModel>();
  for (const spec of specs) {
    built.set(spec.name, buildOne(spec, built));
  }
  for (const [name, model] of built) BUILT.set(name, model);
  BUILT.set(fingerprint, built.values().next().value as AnyModel);
  // 元数据模型也登记一份描述符：按名字工作的端口（`db.queries()` / `db.view()` /
  // `db.pages()` …）靠它拿列名与 `bigint` 投影口径。只补不覆盖（见文件头）。
  for (const descriptor of descriptorsOfSpecs(specs)) {
    if (descriptorOfModelNamed(descriptor.name) === undefined) {
      registerDescriptors([descriptor])
    }
  }
  return specs.map((spec) => built.get(spec.name) as AnyModel);
}

/**
 * 同一模型名的元数据变了。
 *
 * 这条不是「实现偷懒」：`@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 `Map`，
 * 没有删除入口（`dist/index.mjs` 只有 `ALL_MODEL_MAP.set`）。所以进程内无法
 * 「换掉一个已建模型」。唯一正确的处置是让调用方重启，而不是悄悄返回旧模型
 * （那个症状是「元数据改了、DDL 没变」，且没有任何报错）。
 */
export class SpecChangedError extends Error {
  constructor(readonly models: ReadonlyArray<string>) {
    super(
      `tgm-ext: 模型 ${models.join(', ')} 的结构变了，但进程里已经建过同名模型。`
        + 'ts-grm 的模型注册表是进程级的、没有删除入口，所以改结构必须重启进程。'
        + '（这条不是缓存过期问题：就地替换会让 @ts-grm/core 抛 Duplicate models with same name。）',
    );
    this.name = 'SpecChangedError';
  }
}

/** 建一个模型。`built` 是「已建出来的模型」，供关联按名字取目标。 */
function buildOne(spec: ModelSpec, built: ReadonlyMap<string, AnyModel>): AnyModel {
  const columns = new Map(spec.columns.map((column) => [column.property, column] as const));
  const associations = new Map(
    (spec.associations ?? []).map((association) => [association.property, association] as const),
  );

  /**
   * 属性的顺序 = 声明顺序。
   *
   * ts-grm 的 `Entity._createDeclaredProps()` 是 `new this._ctor()` 之后
   * `for (const propName in instance)` —— **实例上有哪些键、以什么顺序**就是属性表。
   * 顺序影响 DDL 里的列顺序，所以这里严格按元数据的顺序 `defineProperty`。
   */
  const properties: ReadonlyArray<readonly [string, () => unknown]> = [
    ...spec.columns.map((column) => [column.property, () => scalarPropOf(column)] as const),
    ...(spec.associations ?? []).map((association) => [
      association.property,
      () => associationPropOf(association, built),
    ] as const),
  ];

  const ModelClass = class {
    constructor() {
      for (const [property, make] of properties) {
        Object.defineProperty(this, property, {
          value: make(),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
  };
  Object.defineProperty(ModelClass, 'name', { value: `${spec.name}Model` });

  void columns;
  void associations;

  return model(
    spec.name as never,
    spec.idKey as never,
    ModelClass as never,
    // 表名显式给：默认策略是 `snakeCase(模型名)`，推不出 `system_tenant_package` 这类名字。
    (ctx) => {
      ctx.table(spec.tableName);
    },
  );
}

interface NullableCapable {
  nullable(): unknown;
}

/** 标量属性 —— 与 `model.ts` 的 `basePropOf()` 同一套类型词，但参数来自元数据。 */
function scalarPropOf(column: ColumnSpec): unknown {
  const base = scalarBaseOf(column);
  return column.nullable === true ? (base as NullableCapable).nullable() : base;
}

function scalarBaseOf(column: ColumnSpec): NullableCapable {
  const asString = column.asString ?? true;
  switch (column.column.p) {
    case 'i8':
      return prop.i8() as unknown as NullableCapable;
    case 'i16':
      return prop.i16() as unknown as NullableCapable;
    case 'i32':
      return prop.i32() as unknown as NullableCapable;
    case 'i64':
      // `bigint` 一律 `.asString()`：不加时 JS 侧是 number，19 位雪花编号越过 2^53
      // 后末几位被舍入（`model.ts` 的 `propOf()` 有实测数字）。
      return (asString ? prop.i64().asString() : prop.i64()) as unknown as NullableCapable;
    case 'f32':
      return prop.f32() as unknown as NullableCapable;
    case 'f64':
      return prop.f64() as unknown as NullableCapable;
    case 'num':
      return prop.num(column.column.precision, column.column.scale) as unknown as NullableCapable;
    case 'str':
      return prop.str(column.column.length) as unknown as NullableCapable;
    case 'text':
      return prop.text() as unknown as NullableCapable;
    case 'dt':
      return prop.dt() as unknown as NullableCapable;
    case 'bool':
      return prop.bool() as unknown as NullableCapable;
    case 'bool-nullable':
      // 见 `ScalarSpec.bool-nullable` 的注释：不是「更啰嗦的 bool」，是**唯一的正确写法**。
      return prop.scalar(ScalarProvider.of({
        valueType: z.boolean(),
        sqlType: ScalarType.BOOL,
        toValue: (value: unknown): boolean =>
          value === true || value === 1 || value === '1' || value === 't',
        toSql: (value: boolean): boolean => value,
      })) as unknown as NullableCapable;
  }
}

/**
 * 关联属性。
 *
 * `m2o` / `o2o` 传**目标模型实例**（不是 lambda —— 那只能用于递归自关联，
 * 普通关系会抛 `Lambda argument can only be used for recursive assocaitions`）。
 * `o2m` 传目标 + `mappedBy`，只产生逻辑集合，不产生列。
 */
function associationPropOf(
  association: AssociationSpec,
  built: ReadonlyMap<string, AnyModel>,
): unknown {
  const target = built.get(association.target);
  if (target === undefined) {
    // 走到这里说明两阶段被破坏了（`model()` 之前就求值了 prop）。显式说清，
    // 而不是让 ts-grm 抛 `The associated model must be specified`。
    throw new Error(
      `tgm-ext: 关联 ${association.property} 的目标模型 ${association.target} 还没建出来。`
        + 'buildModelsFromSpecs() 按声明顺序建模型；若你的元数据里有关联指向后面的模型，'
        + '请检查是否有人提前触发了 resolve（例如在 buildModelsFromSpecs() 之前调 createSchema()）。',
    );
  }
  switch (association.kind) {
    case 'm2o': {
      const base = prop.m2o(target as never);
      return association.nullable === true ? base.nullable() : base;
    }
    case 'o2o': {
      const base = prop.o2o(target as never);
      return association.nullable === true ? base.nullable() : base;
    }
    case 'o2m':
      return prop.o2m(target as never).mappedBy(association.mappedBy as never);
  }
}

// ---- 元数据 → 描述符（给按名字工作的端口用） ---------------------------------

/**
 * 一份元数据对应的**描述符**。
 *
 * 描述符是 `tgm-ext` 按名字读写的公共面（`queries` / `view` / `pages` / `selects` /
 * `inserts` / `updates` / `deletes`），它需要「属性名 → 列名 + 列类型」。元数据里的
 * 列名没有显式给，规则与 ts-grm 的默认命名策略一致：`snakeCase(属性名)`。
 *
 * 关联的外键列**一并派生**：`m2o` / `o2o` 在 ts-grm 里会生成
 * `<关联属性><目标主键首字母大写>`（`store` + `id` → `storeId`），列名同样走
 * `snakeCase`。描述符里没有它，调用方就无法投影 / 筛选这一列。
 */
export function descriptorsOfSpecs(
  specs: ReadonlyArray<ModelSpec>,
): ReadonlyArray<ModelDescriptor> {
  const byName = new Map(specs.map((spec) => [spec.name, spec] as const))
  return specs.map((spec) => descriptorOfSpec(spec, byName))
}

function descriptorOfSpec(
  spec: ModelSpec,
  byName: ReadonlyMap<string, ModelSpec>,
): ModelDescriptor {
  const columns: Record<string, DescriptorColumn> = {}
  for (const column of spec.columns) {
    columns[column.property] = descriptorColumnOf(
      column.property,
      column.column,
      column.nullable === true,
      column.property === spec.idKey,
    )
  }
  for (const association of spec.associations ?? []) {
    // `o2m` 是纯逻辑集合，不产生列（见 `AssociationSpec` 的注释）。
    if (association.kind === 'o2m') continue
    const target = byName.get(association.target)
    if (target === undefined) {
      // `validateModelSpecs()` 已经拦过这一条；这里再抛一次是为了让「只派生描述符、
      // 不建模型」的调用方也不会拿到一份缺外键的描述符。
      throw new ModelSpecError(
        spec.name,
        `关联 "${association.property}" 的目标模型 "${association.target}" 不在本批元数据里`,
      )
    }
    const targetKey = target.columns.find((column) => column.property === target.idKey)
    if (targetKey === undefined) {
      throw new ModelSpecError(
        spec.name,
        `关联 "${association.property}" 的目标模型 "${association.target}" 没有 idKey 列`,
      )
    }
    const property = `${association.property}${target.idKey.charAt(0).toUpperCase()}${target.idKey.slice(1)}`
    columns[property] = descriptorColumnOf(
      property,
      targetKey.column,
      association.nullable === true,
      false,
    )
  }
  return { name: spec.name, tableName: spec.tableName, columns }
}

/**
 * 标量类型 → 描述符列类型。
 *
 * `DescriptorColumnType` 的词表比 `ScalarSpec` 窄，但**只影响投影是否加 cast**：
 * 描述符端口只对 `bigint` 与 `readAs: 'text'` 走 `cast(… as text)`，其余原样选列。
 * 所以 `text` / `dt` 归到 `varchar`（不加 cast）不会改变 SQL；`num` 保留 `numeric`
 * 是为了让「这是一列十进制」这件事在诊断与命名对拍里仍然可见。
 */
function descriptorTypeOf(scalar: ScalarSpec): DescriptorColumnType {
  switch (scalar.p) {
    case 'i8':
    case 'i16':
    case 'i32':
      return 'integer'
    case 'i64':
      return 'bigint'
    case 'f32':
    case 'f64':
      return 'double precision'
    case 'num':
      return 'numeric'
    case 'str':
    case 'text':
    case 'dt':
      return 'varchar'
    case 'bool':
    case 'bool-nullable':
      return 'boolean'
  }
}

function descriptorColumnOf(
  property: string,
  scalar: ScalarSpec,
  nullable: boolean,
  primary: boolean,
): DescriptorColumn {
  return {
    type: descriptorTypeOf(scalar),
    name: snakeCase(property),
    ...(nullable ? { nullable: true } : {}),
    ...(primary ? { primary: true } : {}),
  }
}

// ---- 与「手写 model()」的对拍 -------------------------------------------------

/**
 * 一份元数据对应的**手写 `model()` 写法**（注释用）。
 *
 * 用途是把「元数据长什么样」与「等价的手写代码长什么样」放在同一处，
 * 让人读 README / 迁移文档时不必自己脑内翻译。不参与运行。
 */
export function describeSpecAsCode(spec: ModelSpec): string {
  const lines = [`const ${spec.name} = model('${spec.name}', '${spec.idKey}', class {`];
  for (const column of spec.columns) {
    const call = scalarCallOf(column);
    const nullable = column.nullable === true && column.column.p !== 'bool-nullable' ? '.nullable()' : '';
    lines.push(`  ${column.property} = ${call}${nullable}`);
  }
  for (const association of spec.associations ?? []) {
    if (association.kind === 'o2m') {
      lines.push(`  ${association.property} = prop.o2m(${association.target}).mappedBy('${association.mappedBy}')`);
    } else {
      const nullable = association.nullable === true ? '.nullable()' : '';
      lines.push(`  ${association.property} = prop.${association.kind}(${association.target})${nullable}`);
    }
  }
  lines.push(`})`);
  return lines.join('\n');
}

function scalarCallOf(column: ColumnSpec): string {
  const asString = column.asString ?? true;
  switch (column.column.p) {
    case 'i64':
      return asString ? 'prop.i64().asString()' : 'prop.i64()';
    case 'str':
      return `prop.str(${column.column.length})`;
    case 'num':
      return `prop.num(${column.column.precision}, ${column.column.scale})`;
    case 'bool-nullable':
      return 'prop.scalar(ScalarProvider.of({ valueType: z.boolean(), sqlType: ScalarType.BOOL, … }))';
    case 'text':
      return 'prop.text()';
    default:
      return `prop.${column.column.p}()`;
  }
}

/** 清空缓存 —— **只给用例用**。生产代码没有正当理由调它（见 `SpecChangedError`）。 */
export function resetModelSpecCacheForTests(): void {
  BUILT.clear();
}

/** 让 `applyPatches()` 在本模块被 import 时已执行（`prop.default` / `autoIncrement` 依赖它）。 */
applyPatches();
