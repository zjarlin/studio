package site.addzero.platform.lowcode

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.Serialized
import org.babyfish.jimmer.sql.Table
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.sql
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.lowcode.generator.LsiLowcodeContract
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.toLowcodeRestContract
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.JsonNode
import kotlin.reflect.KClass

/** 业务数据库中的已编译低代码契约快照。 */
@Entity
@Table(name = "lowcode_runtime_contract")
interface LowcodeRuntimeContract {
    /** 模型或独立契约的稳定键。 */
    @Id
    @Column(name = "contract_key")
    val contractKey: String

    /** 快照所属模块。 */
    @Column(name = "target_module")
    val targetModule: String

    /** 实体 CRUD 路由契约。 */
    @Serialized
    @Column(name = "route_config", sqlType = "JSONB")
    val routeConfig: JsonNode?

    /** 独立业务接口契约。 */
    @Serialized
    @Column(name = "contract_config", sqlType = "JSONB")
    val contractConfig: JsonNode?
}

/** 按元数据稳定键解析业务运行时契约。 */
interface LowcodeContractResolver {
    fun requireModel(modelCode: String): LowcodeRestContract

    fun requireModel(modelCode: String, entityClass: KClass<*>): LowcodeRestContract =
        requireModel(modelCode)

    fun requireContract(contractCode: String): LowcodeRestContract
}

/** 使用业务应用的 Jimmer SQL 客户端读取运行时契约快照。 */
@Single
class SqlLowcodeContractResolver(
    private val sqlClient: KSqlClient,
) : LowcodeContractResolver {
    private val objectMapper = platformObjectMapper()
    private fun requireRecord(key: String): LowcodeRuntimeContract =
        sqlClient.createQuery(LowcodeRuntimeContract::class) {
            where(table.contractKey eq key)
            select(table.fetch(LOWCODE_RUNTIME_CONTRACT_FETCHER))
        }.execute().singleOrNull()
            ?: error("运行时低代码契约不存在: $key，请先发布最新元数据")

    override fun requireModel(modelCode: String): LowcodeRestContract {
        val key = modelContractKey(modelCode)
        val record = requireRecord(key)
        return record.requireRoute(key)
    }

    override fun requireModel(modelCode: String, entityClass: KClass<*>): LowcodeRestContract {
        val qualifiedName = requireNotNull(entityClass.qualifiedName) {
            "低代码实体必须具有全限定名: $entityClass"
        }
        val record = sqlClient.createQuery(LowcodeRuntimeContract::class) {
            where(
                sql(Boolean::class, MODEL_QUALIFIED_NAME_SQL) {
                    expression(table.routeConfig)
                    value(qualifiedName)
                },
            )
            select(table.fetch(LOWCODE_RUNTIME_CONTRACT_FETCHER))
        }.execute().singleOrNull()
            ?: error("运行时低代码契约不存在: $modelCode，实体: $qualifiedName，请先发布最新元数据")
        return record.requireRoute(modelCode)
    }

    private fun LowcodeRuntimeContract.requireRoute(key: String): LowcodeRestContract {
        val routeConfig = requireNotNull(routeConfig) {
            "运行时低代码契约类型错误，模型契约缺少 route_config: $key"
        }
        val route = objectMapper.treeToValue(routeConfig, LsiLowcodeRoute::class.java)
        return route.toLowcodeRestContract()
    }

    override fun requireContract(contractCode: String): LowcodeRestContract {
        val key = apiContractKey(contractCode)
        val record = requireRecord(key)
        val contractConfig = requireNotNull(record.contractConfig) {
            "运行时低代码契约类型错误，独立契约缺少 contract_config: $key"
        }
        val contract = objectMapper.treeToValue(contractConfig, LsiLowcodeContract::class.java)
        return contract.toLowcodeRestContract()
    }

}

internal fun modelContractKey(modelCode: String): String = "MODEL:$modelCode"

internal fun apiContractKey(contractCode: String): String = "CONTRACT:$contractCode"

private val LOWCODE_RUNTIME_CONTRACT_FETCHER = newFetcher(LowcodeRuntimeContract::class).by {
    allScalarFields()
}

private const val MODEL_QUALIFIED_NAME_SQL = "%e ->> 'qualifiedName' = %v"
