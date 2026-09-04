package site.addzero.biz.iot
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.DeviceNodeTypeTreeOutput
import site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput
import site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput
import site.addzero.biz.iot.device.generated.dto.FastTopologyInput
import site.addzero.biz.iot.device.generated.dto.IotDeviceTopologyGraphOutput
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.IotDeviceCategory
import site.addzero.biz.iot.device.generated.service.IotDeviceCategoryService
import site.addzero.biz.iot.device.generated.service.IotDeviceService
import site.addzero.biz.iot.device.generated.service.IotDeviceTopologyService
import site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan
import site.addzero.biz.iot.inspection.plan.generated.service.IotPatrolPlanService
import site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask
import site.addzero.biz.iot.inspection.task.generated.service.IotPatrolTaskService
import site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan
import site.addzero.biz.iot.maintenance.generated.service.IotMaintenancePlanService
import site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask
import site.addzero.biz.iot.maintenance.task.generated.service.IotMaintenanceTaskService
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.product.generated.entity.IotProductCategory
import site.addzero.biz.iot.product.generated.service.IotCatalogQueryService
import site.addzero.biz.iot.product.generated.service.IotProductService
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.lowcode.IExcelService
import site.addzero.platform.lowcode.IService
import kotlin.reflect.KClass

internal class TestIotDeviceCrudService : TestIotExcelCrudService<IotDevice>(
    entityClass = IotDevice::class,
    modelCode = "iotDevice",
), IotDeviceService

internal class TestIotDeviceCategoryCrudService : TestIotCrudService<IotDeviceCategory>(
    entityClass = IotDeviceCategory::class,
    modelCode = "iotDeviceCategory",
), IotDeviceCategoryService

internal class TestIotProductCrudService : TestIotExcelCrudService<IotProduct>(
    entityClass = IotProduct::class,
    modelCode = "iotProduct",
), IotProductService

internal class TestIotPatrolPlanCrudService : TestIotExcelCrudService<IotPatrolPlan>(
    entityClass = IotPatrolPlan::class,
    modelCode = "iotPatrolPlan",
), IotPatrolPlanService

internal class TestIotPatrolTaskCrudService : TestIotCrudService<IotPatrolTask>(
    entityClass = IotPatrolTask::class,
    modelCode = "iotPatrolTask",
), IotPatrolTaskService

internal class TestIotMaintenancePlanCrudService : TestIotCrudService<IotMaintenancePlan>(
    entityClass = IotMaintenancePlan::class,
    modelCode = "iotMaintenancePlan",
), IotMaintenancePlanService

internal class TestIotMaintenanceTaskCrudService : TestIotExcelCrudService<IotMaintenanceTask>(
    entityClass = IotMaintenanceTask::class,
    modelCode = "iotMaintenanceTask",
), IotMaintenanceTaskService

internal abstract class TestIotCrudService<E : Any>(
    override val entityClass: KClass<E>,
    modelCode: String,
) : IService<E> {
    override val contract = runtimeModelContract(modelCode)
    var pageCalls: Int = 0
    var pageNo: Int? = null
    var pageSize: Int? = null
    var moveCommand: CrudTreeMoveCommand? = null

    override suspend fun create(entity: E): E = entity

    override suspend fun upsert(entity: E): E = entity

    override suspend fun update(entity: E): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): E? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> {
        pageCalls += 1
        this.pageNo = pageNo
        this.pageSize = pageSize
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = emptyList()

    override suspend fun listByCondition(condition: E?): List<E> = emptyList()

    override suspend fun move(command: CrudTreeMoveCommand): Boolean {
        moveCommand = command
        return true
    }
}

internal abstract class TestIotExcelCrudService<E : Any>(
    entityClass: KClass<E>,
    modelCode: String,
) : TestIotCrudService<E>(entityClass, modelCode), IExcelService<E> {
    override val spec = CrudExcelSpec(
        importEnabled = true,
        exportEnabled = true,
        fileName = "test.xls",
        templateFileName = "test-template.xls",
        sheetName = "data",
        importColumns = listOf(TEST_EXCEL_COLUMN),
        exportColumns = listOf(TEST_EXCEL_COLUMN),
    )

    override suspend fun importTemplate(): CrudExcelFile = CrudExcelFile("test-template.xls", byteArrayOf())

    override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile =
        CrudExcelFile("test.xls", byteArrayOf())

    override suspend fun import(bytes: ByteArray, updateSupport: Boolean): Int = 0
}

internal object EmptyIotCatalogQueryService : IotCatalogQueryService {
    override suspend fun findPowerTopologyCategoryTypeTree(): List<DeviceNodeTypeTreeOutput> = emptyList()

    override suspend fun findRecentDeviceAddresses(): List<String> = emptyList()
}

internal object EmptyIotDeviceTopologyService : IotDeviceTopologyService {
    override suspend fun createFastTopology(command: FastTopologyInput): List<DeviceTreeNodeOutput> = emptyList()

    override suspend fun deleteTopologyNode(
        rulePlanId: Long?,
        parentDeviceId: Long?,
        deviceId: Long,
        relation: String?,
    ): List<DeviceTreeNodeOutput> = emptyList()

    override suspend fun editTopologyNode(command: DeviceTopologyNodeSaveInput): List<DeviceTreeNodeOutput> = emptyList()

    override suspend fun findTopology(
        deviceId: Long?,
        depth: Int?,
        keyword: String?,
    ): IotDeviceTopologyGraphOutput = IotDeviceTopologyGraphOutput(emptyList(), emptyList())

    override suspend fun findTopologyTree(
        rulePlanId: Long?,
        categoryType: String?,
        selectParentMode: Boolean,
        keyword: String?,
        relation: String?,
    ): List<DeviceTreeNodeOutput> = emptyList()

    override suspend fun saveTopologyNode(command: DeviceTopologyNodeSaveInput): List<DeviceTreeNodeOutput> = emptyList()
}

private val TEST_EXCEL_COLUMN = CrudExcelColumn(
    propertyName = "id",
    title = "编号",
    required = false,
    type = "integer",
)
