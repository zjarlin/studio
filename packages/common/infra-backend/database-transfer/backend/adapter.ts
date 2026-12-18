import type { TableDefinition, QueryDatabase } from './sql.ts'
import type {
    DatabaseTransferDocument,
    DatabaseTransferSummary,
    DatabaseTransferValue
} from '../shared/index.ts'

/** 每种方言只需实现的三段动作，导出/导入编排由公共层统一完成。 */
export interface DatabaseTransferDialectAdapter {
    inspect(database: QueryDatabase, schemas: readonly string[]): Promise<TableDefinition[]>
    prepareRead(database: QueryDatabase): Promise<void>
    readRows(
        database: QueryDatabase,
        table: TableDefinition,
        maximumRows: number
    ): Promise<DatabaseTransferValue[][]>
    replace(
        database: QueryDatabase,
        document: DatabaseTransferDocument,
        targetTables: readonly TableDefinition[]
    ): Promise<DatabaseTransferSummary>
}
