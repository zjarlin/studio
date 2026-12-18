/** 公共库向外稳定暴露的失败分类。 */
export type DatabaseTransferErrorCode =
    | 'unsupported-dialect'
    | 'invalid-options'
    | 'invalid-document'
    | 'dialect-mismatch'
    | 'schema-mismatch'
    | 'limit-exceeded'
    | 'unsupported-value'
    | 'dependency-cycle'

/** 带稳定分类和可选原始原因的数据库交换错误。 */
export class DatabaseTransferError extends Error {
    readonly code: DatabaseTransferErrorCode

    constructor(code: DatabaseTransferErrorCode, message: string, options?: ErrorOptions) {
        super(message, options)
        this.name = 'DatabaseTransferError'
        this.code = code
    }
}
