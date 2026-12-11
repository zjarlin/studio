/**
 * `ai_power_fault_prediction` 的本包私有描述符。
 *
 * 为什么不借用契约 CRUD 生成的描述符：
 *
 * 1. 契约 CRUD 的描述符只覆盖契约 `properties` 的子集，而本操作要写
 *    `process_time` / `processor_id` / `updater` / `update_time`；
 * 2. 描述符登记时机由别的包决定，契约操作内核不该再依赖「另一个包的装配走完了没」；
 * 3. 名字带 `Record` 后缀，避免和契约生成的名字相撞。
 *
 * 时间列声明成 `varchar`，与 `iot-alert` 的私有描述符同一条口径：描述符类型表里
 * 没有时间类型，落 `varchar` 之后 PostgreSQL 与 SQLite 都交回原文，写侧直接把
 * `yyyy-MM-dd HH:mm:ss` 文本交给库（PG 按列类型隐式转换）。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

/** 本包读写 `ai_power_fault_prediction` 时使用的模型名。 */
export const POWER_FAULT_PREDICTION_RECORD = 'PowerFaultPredictionRecord'

/**
 * 本操作真正用到的九列。
 *
 * `id` / `tenant_id` 是 bigint，读侧投影会按描述符自动转成十进制字符串；
 * 调用方不得再用 `Number()` 中转，否则 19 位雪花号会落到邻近值。
 */
export const PowerFaultPredictionRecord: ModelDescriptor = {
  name: POWER_FAULT_PREDICTION_RECORD,
  tableName: 'ai_power_fault_prediction',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: true },
    processStatus: { type: 'varchar', name: 'process_status', nullable: true },
    processDescription: { type: 'varchar', name: 'process_description', nullable: true },
    processorId: { type: 'bigint', name: 'processor_id', nullable: true },
    processTime: { type: 'varchar', name: 'process_time', nullable: true },
    updater: { type: 'bigint', name: 'updater', nullable: true },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
  },
}

registerDescriptors([PowerFaultPredictionRecord])
