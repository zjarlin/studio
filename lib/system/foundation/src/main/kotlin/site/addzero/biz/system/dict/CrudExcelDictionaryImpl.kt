package site.addzero.biz.system.dict

import site.addzero.biz.system.generated.constants.FoundationConstants.ENABLED_STATUS
import site.addzero.biz.system.dict.generated.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Single
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.crud.excel.service.CrudExcelDictionarySpi

/** 从数据库实时加载 Excel 模板、导入和导出使用的字典项。 */
@Single
class CrudExcelDictionaryImpl(
    private val sqlClient: KSqlClient,
) : CrudExcelDictionarySpi {
    override suspend fun findOptions(codes: Set<String>): Map<String, List<CrudExcelDictionaryOption>> {
        if (codes.isEmpty()) {
            return emptyMap()
        }
        return withContext(Dispatchers.IO) {
            sqlClient.createQuery(DictData::class) {
                where(table.dictType valueIn codes)
                where(table.status eq ENABLED_STATUS)
                orderBy(table.dictType.asc(), table.sort.asc(), table.id.asc())
                select(table)
            }.execute().groupBy(DictData::dictType) { item ->
                CrudExcelDictionaryOption(item.value, item.label)
            }
        }
    }
}
