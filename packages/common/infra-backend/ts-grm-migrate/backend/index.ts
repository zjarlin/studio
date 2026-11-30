// ts-grm 增量迁移规划器：读库 + 比模型 → 产出 Flyway 命名的增量 SQL。
// 执行与记账不在这里（归 @zjarlin/system-database 的 Flyway 兼容引擎）。
export * from './planner.ts'
export type { ModelScalarType, TypeVerdict } from './schema/types.ts'
export { compareTypes, modelFamily, typeFamily } from './schema/types.ts'
export { normalizeType, scopeParams } from './introspector/postgres.ts'
export type { DialectName } from './dialect.ts'
export { DIALECT_NAMES, DIALECTS, dialectInfo, IMPLEMENTED_DIALECT_NAMES } from './dialect.ts'
export type {
  AlterTable,
  Change,
  ColumnChange,
  ConstraintChange,
  CreateTable,
  DestructiveChange,
  Diff,
  DropTable,
  IndexChange,
} from './diff/types.ts'
export { SchemaDiffer } from './differ.ts'
export { abnormalDrift, describeDiff, type SchemaDrift } from './drift.ts'
export type { DdlContext, DdlGenerator } from './ddl.ts'
export { PostgresDdlGenerator } from './ddl/postgres.ts'
export type { Dialect, IntrospectionOptions, Introspector } from './introspector.ts'
export type { PostgresIntrospectorOptions } from './introspector/postgres.ts'
export { PostgresIntrospector } from './introspector/postgres.ts'
export type { SchemaDriver } from './schema/adapter.ts'
export { tableDefsToSchema, toPhysicalName } from './schema/adapter.ts'
export type {
  DescriptorColumn,
  DescriptorsToSchemaOptions,
  ModelTableDescriptor,
} from './schema/descriptors.ts'
export { descriptorsToSchema } from './schema/descriptors.ts'
export type {
  MetadataColumn,
  MetadataIndex,
  MetadataTable,
  MetadataToSchemaOptions,
} from './schema/metadata.ts'
export { genDDL, mergeSchemas, metadataToSchema } from './schema/metadata.ts'
export type { TableMatcher, TablePattern } from './table-filter.ts'
export { createTableMatcher, globToRegExp } from './table-filter.ts'
export type {
  CheckConstraint,
  Column,
  Constraint,
  ConstraintKind,
  ForeignKeyConstraint,
  Index,
  OnDelete,
  PrimaryKeyConstraint,
  Schema,
  Table,
  UniqueConstraint,
} from './schema/model.ts'
export { emptySchema } from './schema/model.ts'
export type { SqlQueryable } from './sql.ts'
