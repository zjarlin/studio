package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.IotDeviceConfig
import site.addzero.biz.iot.device.generated.dto.IotDeviceExcelCatalog
import site.addzero.biz.iot.device.generated.dto.IotDeviceImportProduct
import site.addzero.biz.iot.device.generated.dto.ModbusConnectionConfig
import site.addzero.biz.iot.device.generated.dto.S7ConnectionConfig
import site.addzero.biz.iot.device.generated.service.IotDeviceImportCompletionPublisher



import site.addzero.biz.iot.product.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.ast.mutation.AssociatedSaveMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.product.generated.entity.by as productBy
import site.addzero.biz.iot.product.generated.entity.protocol as productProtocol
import site.addzero.biz.iot.protocol.generated.entity.protocolType
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.crud.excel.service.CrudExcelDictionarySpi
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.excel.service.CrudExcelImportSpi
import site.addzero.platform.crud.excel.model.CrudExcelRawRow
import site.addzero.platform.crud.excel.model.CrudExcelTemplate
import site.addzero.platform.crud.excel.model.CrudExcelTemplateColumn
import site.addzero.platform.crud.entity.service.CrudPageQuery
import site.addzero.platform.persistence.Transaction
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 保留旧设备 Excel 的动态关联列和协议配置行为。 */
@Single
class IotDeviceExcelImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val dictionaryProvider: CrudExcelDictionarySpi,
    private val mutationValidator: IotDeviceMutationValidator,
    private val importCompletionPublisher: IotDeviceImportCompletionPublisher,
    private val callContextProvider: CallContextProvider,
) : CrudExcelImportSpi<IotDevice>, CrudExcelExportSpi<IotDevice> {
    override val entityClass = IotDevice::class

    override suspend fun template(): CrudExcelTemplate = deviceImportTemplate(loadCatalog())

    override suspend fun import(
        rows: List<CrudExcelRawRow>,
        updateSupport: Boolean,
    ): Int {
        val context = callContextProvider.current
        if (rows.isEmpty()) {
            throw ValidationException("设备导入数据不能为空")
        }
        val catalog = loadCatalog()
        val affectedRowCount = transaction {
            val duplicateDeviceKey = rows.map { row -> row.required(DEVICE_KEY_TITLE) }
                .groupingBy { deviceKey -> deviceKey.lowercase() }
                .eachCount()
                .entries
                .firstOrNull { (_, count) -> count > 1 }
                ?.key
            if (duplicateDeviceKey != null) {
                throw ValidationException("Excel 中设备编码重复：$duplicateDeviceKey")
            }
            val deviceKeys = rows.mapTo(linkedSetOf()) { row -> row.required(DEVICE_KEY_TITLE) }
            val existingByDeviceKey = findExistingDevices(deviceKeys)
            val devices = rows.map { row ->
                row.toDevice(catalog, existingByDeviceKey, updateSupport, context.userId)
            }
            devices.forEach(mutationValidator::validateNameUniqueInCategories)
            sqlClient.saveEntities(devices) {
                setMode(if (updateSupport) SaveMode.UPSERT else SaveMode.INSERT_ONLY)
                setAssociatedModeAll(AssociatedSaveMode.MERGE)
                setAssociatedMode(DEVICE_CATEGORIES_PROP, AssociatedSaveMode.VIOLENTLY_REPLACE)
            }.totalAffectedRowCount
        }
        importCompletionPublisher.publish(
            iotDeviceImportCompletedNotification(
                operatorUserId = context.userId,
                tenantId = context.visitTenantId,
                importedDeviceCount = rows.size,
                updateSupport = updateSupport,
            ),
        )
        return affectedRowCount
    }

    override suspend fun load(
        query: CrudPageQuery<IotDevice>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val dictionary = dictionaryProvider.findOptions(setOf(COMMON_STATUS_DICT))[COMMON_STATUS_DICT]
            .orEmpty()
            .associateBy(CrudExcelDictionaryOption::value)
        val devices = query.page(1, -1, conditions).list
        return CrudExcelExportData(
            rows = devices.map { device ->
                mapOf(
                    "deviceKey" to device.deviceKey,
                    "name" to device.name,
                    "categoryNames" to device.categories.joinToString { category -> category.name.orEmpty() },
                    "address" to device.address,
                    "status" to (dictionary[device.status.toString()]?.label ?: device.status),
                    "keepaliveTime" to device.keepaliveTime,
                    "productName" to device.product?.name,
                    "productModel" to device.product?.model,
                )
            },
        )
    }

    private suspend fun loadCatalog(): IotDeviceExcelCatalog = withContext(Dispatchers.IO) {
        val categories = sqlClient.createQuery(IotDeviceCategory::class) {
            select(table.fetch(DEVICE_CATEGORY_IMPORT_FETCHER))
        }.execute()
        val categoriesByPath = categories.groupBy { category ->
            normalizeDeviceImportCategoryPath(category.name.orEmpty())
        }
        val products = sqlClient.createQuery(IotProduct::class) {
            where(table.productProtocol.protocolType valueIn IMPORTABLE_PROTOCOL_TYPES)
            select(table.fetch(PRODUCT_IMPORT_FETCHER))
        }.execute().map { product ->
            IotDeviceImportProduct(
                id = product.id,
                name = product.name,
                protocolType = checkNotNull(product.protocol?.protocolType),
            )
        }
        val productsByName = products.groupBy { product -> product.name.orEmpty().trim() }
            .filterKeys(String::isNotEmpty)
        val dictionaries = dictionaryProvider.findOptions(setOf(COMMON_STATUS_DICT, S7_PLC_TYPE_DICT))
        IotDeviceExcelCatalog(categoriesByPath, productsByName, dictionaries)
    }

    private fun findExistingDevices(deviceKeys: Set<String>): Map<String, IotDevice> =
        sqlClient.createQuery(IotDevice::class) {
            where(table.deviceKey valueIn deviceKeys)
            select(table.fetch(DEVICE_KEY_FETCHER))
        }.execute().associateBy { device -> device.deviceKey.orEmpty() }
}

internal fun deviceImportTemplate(catalog: IotDeviceExcelCatalog): CrudExcelTemplate = CrudExcelTemplate(
    columns = DEVICE_IMPORT_COLUMNS.map { column ->
        column.copy(
            options = when (column.title) {
                DEVICE_CATEGORY_TITLE -> catalog.categoryPaths
                PRODUCT_TITLE -> catalog.productNames
                STATUS_TITLE -> catalog.dictionaryLabels(COMMON_STATUS_DICT)
                PLC_TYPE_TITLE -> catalog.dictionaryLabels(S7_PLC_TYPE_DICT)
                else -> column.options
            },
        )
    },
)

internal val IotDeviceExcelCatalog.categoryPaths: List<String>
    get() = categoriesByPath.keys.filter(String::isNotEmpty).sorted()

internal val IotDeviceExcelCatalog.productNames: List<String>
    get() = productsByName.keys.sorted()

internal fun IotDeviceExcelCatalog.dictionaryLabels(code: String): List<String> =
    dictionaries[code].orEmpty().map(CrudExcelDictionaryOption::label).distinct()

internal fun IotDeviceExcelCatalog.dictionaryValue(code: String, rawValue: String, title: String): String {
    val value = rawValue.trim()
    val options = dictionaries[code].orEmpty()
    if (options.any { option -> option.value == value }) {
        return value
    }
    val matches = options.filter { option -> option.label == value }
    if (matches.size > 1) {
        throw ValidationException("Excel 列 $title 的字典标签 '$value' 对应多个值")
    }
    return matches.singleOrNull()?.value ?: value
}

internal fun IotDeviceExcelCatalog.category(path: String, rowNumber: Int): IotDeviceCategory {
    val normalizedPath = normalizeDeviceImportCategoryPath(path)
    return categoriesByPath[normalizedPath]
        ?.singleOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：设备类型不存在或路径不唯一：$path")
}

internal fun IotDeviceExcelCatalog.product(name: String, rowNumber: Int): IotDeviceImportProduct =
    productsByName[name.trim()]
        ?.singleOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：所属产品不存在或名称不唯一：$name")

private fun CrudExcelRawRow.toDevice(
    catalog: IotDeviceExcelCatalog,
    existingByDeviceKey: Map<String, IotDevice>,
    updateSupport: Boolean,
    userId: Long?,
): IotDevice {
    val deviceKey = required(DEVICE_KEY_TITLE)
    val existing = existingByDeviceKey[deviceKey]
    if (existing != null && !updateSupport) {
        throw ValidationException("设备编码已存在：$deviceKey")
    }
    val category = catalog.category(required(DEVICE_CATEGORY_TITLE), rowNumber)
    val product = catalog.product(required(PRODUCT_TITLE), rowNumber)
    val protocolType = product.protocolType
    val status = catalog.dictionaryValue(COMMON_STATUS_DICT, required(STATUS_TITLE), STATUS_TITLE)
        .toIntOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：$STATUS_TITLE 必须是有效字典值")
    val keepaliveTime = required(KEEPALIVE_TITLE).toIntOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：$KEEPALIVE_TITLE 必须是整数")
    return IotDevice {
        existing?.id?.let { existingId -> id = existingId }
        name = required(DEVICE_NAME_TITLE)
        this.deviceKey = deviceKey
        this.status = status
        this.keepaliveTime = keepaliveTime
        address = optional(ADDRESS_TITLE)
        installDate = optional(INSTALL_DATE_TITLE)?.toImportDate(rowNumber)
        categories = listOf(IotDeviceCategory { id = category.id })
        this.product = IotProduct { id = product.id }
        config = buildImportedDeviceConfig(rowNumber, protocolType, values, catalog)
        updater = userId?.let { id -> SystemUser { this.id = id } }
        if (existing == null) {
            creator = userId?.let { id -> SystemUser { this.id = id } }
        }
    }
}

internal fun buildImportedDeviceConfig(
    rowNumber: Int,
    protocolType: Int,
    values: Map<String, String>,
    dictionaryCatalog: IotDeviceExcelCatalog? = null,
): IotDeviceConfig = when (protocolType) {
    MODBUS_PROTOCOL_TYPE -> buildModbusConfig(rowNumber, values)
    S7_PROTOCOL_TYPE -> buildS7Config(rowNumber, values, dictionaryCatalog)
    else -> throw ValidationException("Excel第${rowNumber}行：所属产品协议不是S7或Modbus")
}

private fun buildS7Config(
    rowNumber: Int,
    values: Map<String, String>,
    catalog: IotDeviceExcelCatalog?,
): IotDeviceConfig {
    requireBlankProtocolValue(rowNumber, values, MODBUS_UNIT_ID_TITLE, "S7")
    requireBlankProtocolValue(rowNumber, values, MODBUS_BASE_ADDRESS_TITLE, "S7")
    val plcType = values[PLC_TYPE_TITLE]?.let { value ->
        catalog?.dictionaryValue(S7_PLC_TYPE_DICT, value, PLC_TYPE_TITLE) ?: value
    }
    return IotDeviceConfig(
        s7 = S7ConnectionConfig(
            ip = values.required(rowNumber, CONNECTION_ADDRESS_TITLE),
            port = values.optionalInteger(rowNumber, PORT_TITLE, 1..65535)?.toString(),
            plcType = plcType,
        ),
    )
}

private fun buildModbusConfig(rowNumber: Int, values: Map<String, String>): IotDeviceConfig {
    requireBlankProtocolValue(rowNumber, values, PLC_TYPE_TITLE, "Modbus")
    return IotDeviceConfig(
        modbus = ModbusConnectionConfig(
            host = values.required(rowNumber, CONNECTION_ADDRESS_TITLE),
            port = values.optionalInteger(rowNumber, PORT_TITLE, 1..65535)?.toString(),
            unitId = values.optionalInteger(rowNumber, MODBUS_UNIT_ID_TITLE, 0..255)?.toString(),
            baseAddress = values.optionalInteger(rowNumber, MODBUS_BASE_ADDRESS_TITLE, 0..65535)?.toString(),
        ),
    )
}

private fun requireBlankProtocolValue(
    rowNumber: Int,
    values: Map<String, String>,
    title: String,
    protocol: String,
) {
    val value = values[title] ?: return
    throw ValidationException("Excel第${rowNumber}行：$protocol 产品不能填写$title（当前值：$value）")
}

private fun Map<String, String>.required(rowNumber: Int, title: String): String =
    get(title)?.trim()?.takeIf(String::isNotEmpty)
        ?: throw ValidationException("Excel第${rowNumber}行：${title}不能为空")

private fun Map<String, String>.optionalInteger(
    rowNumber: Int,
    title: String,
    range: IntRange,
): Int? {
    val source = get(title) ?: return null
    val value = source.toIntOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：$title'$source'不是合法整数")
    if (value !in range) {
        throw ValidationException("Excel第${rowNumber}行：$title 必须在 ${range.first}~${range.last} 之间")
    }
    return value
}

private fun CrudExcelRawRow.required(title: String): String = values.required(rowNumber, title)

private fun CrudExcelRawRow.optional(title: String): String? =
    values[title]?.trim()?.takeIf(String::isNotEmpty)

private fun String.toImportDate(rowNumber: Int): LocalDate = runCatching {
    LocalDate.parse(this)
}.recoverCatching {
    LocalDate.parse(this, SLASH_DATE_FORMATTER)
}.getOrElse {
    throw ValidationException("Excel第${rowNumber}行：$INSTALL_DATE_TITLE 格式错误")
}

internal fun normalizeDeviceImportCategoryPath(source: String): String = source
    .replace(IMPORT_PATH_WHITESPACE, "")
    .split(IMPORT_PATH_SEPARATOR)
    .filter(String::isNotEmpty)
    .joinToString("/")

private val DEVICE_IMPORT_COLUMNS = listOf(
    CrudExcelTemplateColumn(DEVICE_NAME_TITLE, true, "示例：1号配电柜PLC"),
    CrudExcelTemplateColumn(DEVICE_KEY_TITLE, true, "DEVICE-001"),
    CrudExcelTemplateColumn(DEVICE_CATEGORY_TITLE, true, "[下拉选择]"),
    CrudExcelTemplateColumn(STATUS_TITLE, true, "开启/关闭"),
    CrudExcelTemplateColumn(KEEPALIVE_TITLE, true, "60"),
    CrudExcelTemplateColumn(ADDRESS_TITLE, example = "天津市滨海新区xxx"),
    CrudExcelTemplateColumn(INSTALL_DATE_TITLE, example = "2026/7/28"),
    CrudExcelTemplateColumn(PRODUCT_TITLE, true, "[下拉选择]"),
    CrudExcelTemplateColumn(CONNECTION_ADDRESS_TITLE, example = "192.168.1.10"),
    CrudExcelTemplateColumn(PORT_TITLE, example = "S7默认102/Modbus默认502"),
    CrudExcelTemplateColumn(PLC_TYPE_TITLE, example = "[S7产品下拉选择]"),
    CrudExcelTemplateColumn(MODBUS_UNIT_ID_TITLE, example = "[Modbus产品填写]"),
    CrudExcelTemplateColumn(MODBUS_BASE_ADDRESS_TITLE, example = "[Modbus产品填写]"),
)
private val DEVICE_CATEGORY_IMPORT_FETCHER = newFetcher(IotDeviceCategory::class).by {
    name()
}
private val PRODUCT_IMPORT_FETCHER = newFetcher(IotProduct::class).productBy {
    name()
    model()
    protocol {
        protocolType()
    }
}
private val DEVICE_KEY_FETCHER = newFetcher(IotDevice::class).by {
    deviceKey()
}
private val DEVICE_CATEGORIES_PROP = ImmutableType.get(IotDevice::class.java).props.getValue("categories")
private val IMPORT_PATH_WHITESPACE = Regex("\\s+")
private val IMPORT_PATH_SEPARATOR = Regex("[/\\-，,.]+")
private val SLASH_DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyy/M/d")
private val IMPORTABLE_PROTOCOL_TYPES = setOf(4, 5)
private const val MODBUS_PROTOCOL_TYPE = 4
private const val S7_PROTOCOL_TYPE = 5
private const val COMMON_STATUS_DICT = "common_status"
private const val S7_PLC_TYPE_DICT = "iot_s7_plc_type"
private const val DEVICE_NAME_TITLE = "设备名称"
private const val DEVICE_KEY_TITLE = "设备编码"
private const val DEVICE_CATEGORY_TITLE = "设备类型"
private const val STATUS_TITLE = "设备启用状态"
private const val KEEPALIVE_TITLE = "心跳保活时间"
private const val ADDRESS_TITLE = "设备地址"
private const val INSTALL_DATE_TITLE = "安装日期"
private const val PRODUCT_TITLE = "所属产品"
private const val CONNECTION_ADDRESS_TITLE = "连接地址"
private const val PORT_TITLE = "端口"
private const val PLC_TYPE_TITLE = "PLC型号"
private const val MODBUS_UNIT_ID_TITLE = "从站ID"
private const val MODBUS_BASE_ADDRESS_TITLE = "起始地址"
