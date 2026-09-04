package site.addzero.platform.lowcode

import site.addzero.platform.crud.excel.service.CrudExcelOperations

/** 依据实体元数据提供 Excel 导入导出能力的 Service。 */
interface IExcelService<E : Any> : IService<E>, CrudExcelOperations
