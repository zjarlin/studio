package site.addzero.biz.system

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.table.KPropsLike
import org.koin.core.annotation.Single
import site.addzero.biz.system.generated.constants.FoundationConstants.DEFAULT_ENUM_OUTPUT_MODE
import site.addzero.biz.system.generated.constants.FoundationConstants.DEFAULT_ENUM_OUTPUT_PACKAGE
import site.addzero.biz.system.generated.dto.DictDataPageQuery
import site.addzero.biz.system.generated.dto.DictJdbc2EnumOptions
import site.addzero.biz.system.generated.dto.DictJdbc2EnumTargetModuleOption
import site.addzero.biz.system.generated.dto.DictTypePageQuery
import site.addzero.biz.system.config.generated.entity.SystemConfig
import site.addzero.biz.system.config.generated.entity.category
import site.addzero.biz.system.config.generated.entity.value
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.dict.generated.entity.DictType
import site.addzero.biz.system.dict.generated.entity.enumOutputMode
import site.addzero.biz.system.dict.generated.entity.enumOutputPackage
import site.addzero.biz.system.dict.generated.entity.enumTargetModule
import site.addzero.biz.system.dict.generated.entity.ownerPackage
import site.addzero.platform.core.PageResult
import site.addzero.util.str.optionalTrim

interface SystemFoundationQueries {
    suspend fun findConfigValues(key: String): List<String>

    /** 按分类读取全部配置项（configKey → value）；分类为空时返回空 Map。 */
    suspend fun findConfigEntries(category: String): Map<String, String>

    suspend fun findDictDataPage(query: DictDataPageQuery): PageResult<DictData>

    suspend fun findDictDataByType(type: String): List<DictData>

    suspend fun findDictTypePage(query: DictTypePageQuery): PageResult<DictType>

    suspend fun findDictJdbc2EnumOptions(): DictJdbc2EnumOptions

}

@Single
class SystemFoundationQueriesImpl(
    private val sqlClient: KSqlClient,
) : SystemFoundationQueries {
    override suspend fun findConfigValues(key: String): List<String> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SystemConfig::class) {
            where(table.get<String>("key") eq key)
            select(table.value)
        }.execute()
    }

    override suspend fun findConfigEntries(category: String): Map<String, String> =
        if (category.isEmpty()) {
            emptyMap()
        } else {
            withContext(Dispatchers.IO) {
                sqlClient.createQuery(SystemConfig::class) {
                    where(table.category eq category)
                    select(table)
                }.execute().associate { it.key to it.value }
            }
        }

    override suspend fun findDictDataPage(query: DictDataPageQuery): PageResult<DictData> = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(DictData::class) {
            query.keyword.optionalTrim()?.let { value ->
                where(
                    or(
                        table.get<String>("label") ilike value,
                        table.get<String>("value") ilike value,
                        table.get<String>("dictType") ilike value,
                    ),
                )
            }
            query.status?.let { value -> where(table.get<Int>("status") eq value) }
            query.dictType.optionalTrim()?.let { value -> where(table.get<String>("dictType") eq value) }
            orderBy(table.get<Int>("sort").asc(), table.get<Long>("id").asc())
            select(table)
        }
        statement.toPageResult(query.pageNo, query.pageSize)
    }

    override suspend fun findDictDataByType(type: String): List<DictData> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(DictData::class) {
            where(table.get<String>("dictType") eq type)
            orderBy(table.get<Int>("sort").asc(), table.get<Long>("id").asc())
            select(table)
        }.execute()
    }

    override suspend fun findDictTypePage(query: DictTypePageQuery): PageResult<DictType> = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(DictType::class) {
            query.keyword.optionalTrim()?.let { value ->
                where(or(table.get<String>("name") ilike value, table.get<String>("type") ilike value))
            }
            query.status?.let { value -> where(table.get<Int>("status") eq value) }
            query.dictType.optionalTrim()?.let { value -> where(table.get<String>("type") ilike value) }
            orderBy(table.get<Long>("id").desc())
            select(table)
        }
        statement.toPageResult(query.pageNo, query.pageSize)
    }

    override suspend fun findDictJdbc2EnumOptions(): DictJdbc2EnumOptions = withContext(Dispatchers.IO) {
        val dictTypes = sqlClient.createQuery(DictType::class) {
            orderBy(table.get<String>("type").asc())
            select(table)
        }.execute()
        val ownerPackages = dictTypes.mapNotNull(DictType::ownerPackage).filter(String::isNotBlank).distinct().sorted()
        val outputPackages = dictTypes.mapNotNull(DictType::enumOutputPackage).filter(String::isNotBlank).distinct().sorted()
        val targetModules = dictTypes.filter { type -> !type.enumTargetModule.isNullOrBlank() }
            .groupBy { type -> type.enumTargetModule.orEmpty() }
            .map { (module, types) ->
                val first = types.first()
                DictJdbc2EnumTargetModuleOption(
                    value = module,
                    label = module,
                    ownerPackage = first.ownerPackage.orEmpty(),
                    ownerPackages = types.mapNotNull(DictType::ownerPackage).filter(String::isNotBlank).distinct().sorted(),
                    outputMode = first.enumOutputMode ?: DEFAULT_ENUM_OUTPUT_MODE,
                    outputPackage = first.enumOutputPackage ?: DEFAULT_ENUM_OUTPUT_PACKAGE,
                )
            }
            .sortedBy(DictJdbc2EnumTargetModuleOption::value)
        DictJdbc2EnumOptions(
            targetModules = targetModules,
            ownerPackages = ownerPackages,
            outputPackages = outputPackages,
            defaultOutputMode = DEFAULT_ENUM_OUTPUT_MODE,
            defaultOutputPackage = outputPackages.firstOrNull() ?: DEFAULT_ENUM_OUTPUT_PACKAGE,
        )
    }

}

private fun <P : KPropsLike, E : Any> org.babyfish.jimmer.sql.kt.ast.query.KConfigurableRootQuery<P, E>.toPageResult(
    pageNo: Int,
    pageSize: Int,
): PageResult<E> {
    if (pageSize == -1) {
        val rows = execute()
        return PageResult(rows, rows.size.toLong())
    }
    val page = fetchPage(pageNo - 1, pageSize)
    return PageResult(page.rows, page.totalRowCount)
}
