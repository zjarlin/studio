package site.addzero.platform.lowcode

import org.koin.mp.KoinPlatform
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.tree.model.CrudTreeBreadcrumb
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.crud.excel.service.impl.PersistentCrudExcelOperations
import site.addzero.platform.inject.requireGenericTypeArguments
import kotlin.reflect.KClass

/** 由低代码实体元数据提供 CRUD 实现的通用 Service 基类。 */
abstract class ServiceImpl<E : Any> : IService<E> {
    @Suppress("UNCHECKED_CAST")
    final override val entityClass: KClass<E> =
        this::class.requireGenericTypeArguments(ServiceImpl::class).single() as KClass<E>
    private val modelCode = this::class.qualifiedName.orEmpty()
    private val contractResolver by lazy { KoinPlatform.getKoin().get<LowcodeContractResolver>() }
    private val runtime by lazy { KoinPlatform.getKoin().get<LowcodeRouteRuntimeProvider>().runtime }

    final override val contract: LowcodeRestContract by lazy {
        contractResolver.requireModel(modelCode, entityClass)
    }

    private val operations by lazy {
        contract.createCrudOperations(
            entityClass = entityClass,
            sqlClient = runtime.sqlClient,
            transaction = runtime.transaction,
            callContextProvider = runtime.callContextProvider,
            mutationSpi = runtime.mutationHook(entityClass, contract.modelCode),
        )
    }

    protected fun createMetadataExcelOperations(): CrudExcelOperations {
        val excel = requireNotNull(contract.excel) {
            "${contract.modelName}未配置 Excel 导入导出元数据"
        }
        return PersistentCrudExcelOperations(
            entityClass = entityClass,
            objectMapper = runtime.objectMapper,
            operations = operations,
            spec = excel.toCrudExcelSpec(),
            importSpi = runtime.excelImportProvider(entityClass),
            exportSpi = runtime.excelExportProvider(entityClass),
            dictionarySpi = runtime.excelDictionaryProvider,
        )
    }

    override suspend fun create(entity: E): E = operations.create(entity)

    override suspend fun upsert(entity: E): E = operations.upsert(entity)

    override suspend fun update(entity: E): Int = operations.update(entity)

    override suspend fun delete(id: Long): Boolean = operations.delete(id)

    override suspend fun deleteList(ids: List<Long>): Boolean = operations.deleteList(ids)

    override suspend fun findById(id: Long): E? = operations.findById(id)

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> = operations.page(pageNo, pageSize, conditions)

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = operations.simpleList(conditions)

    override suspend fun listByCondition(condition: E?): List<E> = operations.listByCondition(condition)

    override suspend fun tree(keyword: String?): List<E> = operations.tree(keyword)

    override suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> = operations.breadcrumb(nodeId)

    override suspend fun move(command: CrudTreeMoveCommand): Boolean = operations.move(command)

    override suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean = operations.changeParent(command)
}

/** 仅为元数据启用 Excel 的实体装配导入导出上下文。 */
abstract class ExcelServiceImpl<E : Any> : ServiceImpl<E>(), IExcelService<E> {
    private val excelOperations by lazy { createMetadataExcelOperations() }

    final override val spec: CrudExcelSpec
        get() = excelOperations.spec

    final override suspend fun importTemplate(): CrudExcelFile = excelOperations.importTemplate()

    final override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile =
        excelOperations.export(conditions)

    final override suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int = excelOperations.import(bytes, updateSupport)
}
