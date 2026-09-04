package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.service.UserServiceImpl

import site.addzero.biz.system.user.generated.dto.SystemUserExcelCatalog
import site.addzero.biz.system.user.generated.constants.UserConstants.COMMON_STATUS_DICT
import site.addzero.biz.system.user.generated.constants.UserConstants.DEPARTMENT_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.DETAIL_ADDRESS_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.ENTRY_DATE_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.ID_CARD_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.MOBILE_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.NATION_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.NATIVE_PLACE_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.REALNAME_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.SEX_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.STATUS_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.USERNAME_TITLE
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_INITIAL_PASSWORD_KEY
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_SEX_DICT
import site.addzero.biz.system.user.generated.constants.UserConstants.WORK_NO_TITLE
import site.addzero.biz.system.user.generated.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.SystemFoundationQueries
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
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 保留旧用户 Excel 的部门、角色关联和初始密码行为。 */
@Single
class SystemUserExcelImpl(
    private val sqlClient: KSqlClient,
    private val userService: UserServiceImpl,
    private val foundationQueries: SystemFoundationQueries,
    private val dictionaryProvider: CrudExcelDictionarySpi,
    private val callContextProvider: CallContextProvider,
) : CrudExcelImportSpi<SystemUser>, CrudExcelExportSpi<SystemUser> {
    override val entityClass = SystemUser::class

    override suspend fun template(): CrudExcelTemplate {
        val catalog = loadCatalog()
        return CrudExcelTemplate(
            columns = SYSTEM_USER_IMPORT_COLUMNS.map { column ->
                column.copy(
                    options = when (column.title) {
                        SEX_TITLE -> catalog.dictionaryLabels(USER_SEX_DICT)
                        STATUS_TITLE -> catalog.dictionaryLabels(COMMON_STATUS_DICT)
                        DEPARTMENT_TITLE -> catalog.departmentNames
                        ROLE_TITLE -> catalog.roleNames
                        else -> column.options
                    },
                )
            },
        )
    }

    override suspend fun import(
        rows: List<CrudExcelRawRow>,
        updateSupport: Boolean,
    ): Int {
        if (rows.isEmpty()) {
            return userService.importRows(emptyList(), updateSupport, null)
        }
        val catalog = loadCatalog()
        val users = rows.map { row -> row.toImportedSystemUser(catalog, callContextProvider.current.visitTenantId) }
        val initialPassword = foundationQueries.findConfigValues(USER_INITIAL_PASSWORD_KEY)
            .firstOrNull()
            ?.trim()
            ?.takeIf(String::isNotEmpty)
        return userService.importRows(users, updateSupport, initialPassword)
    }

    override suspend fun load(
        query: CrudPageQuery<SystemUser>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val dictionaries = dictionaryProvider.findOptions(setOf(USER_SEX_DICT, COMMON_STATUS_DICT))
        val sexOptions = dictionaries[USER_SEX_DICT].orEmpty().associateBy(CrudExcelDictionaryOption::value)
        val statusOptions = dictionaries[COMMON_STATUS_DICT].orEmpty().associateBy(CrudExcelDictionaryOption::value)
        val users = query.page(1, -1, conditions).list
        return CrudExcelExportData(
            rows = users.map { user -> user.toExportRow(sexOptions, statusOptions) },
        )
    }

    private suspend fun loadCatalog(): SystemUserExcelCatalog = withContext(Dispatchers.IO) {
        val tenantId = callContextProvider.current.visitTenantId
        val departments = sqlClient.createQuery(SystemDept::class) {
            tenantId?.let { value -> where(table.tenantId eq value) }
            orderBy(table.name.asc())
            select(table)
        }.execute()
        val roles = sqlClient.createQuery(SystemRole::class) {
            tenantId?.let { value -> where(table.tenantId eq value) }
            orderBy(table.name.asc())
            select(table)
        }.execute()
        val dictionaries = dictionaryProvider.findOptions(setOf(USER_SEX_DICT, COMMON_STATUS_DICT))
        SystemUserExcelCatalog(
            departmentIdsByName = departments.toIdsByName(SystemDept::name, SystemDept::id),
            roleIdsByName = roles.toIdsByName(SystemRole::name, SystemRole::id),
            dictionaries = dictionaries,
        )
    }
}

internal val SystemUserExcelCatalog.departmentNames: List<String>
    get() = departmentIdsByName.keys.sorted()

internal val SystemUserExcelCatalog.roleNames: List<String>
    get() = roleIdsByName.keys.sorted()

internal fun SystemUserExcelCatalog.dictionaryLabels(code: String): List<String> =
    dictionaries[code].orEmpty().map(CrudExcelDictionaryOption::label).distinct()

internal fun SystemUserExcelCatalog.dictionaryValue(
    code: String,
    rawValue: String,
    title: String,
    rowNumber: Int,
): String {
    val value = rawValue.trim()
    val options = dictionaries[code].orEmpty()
    if (options.any { option -> option.value == value }) {
        return value
    }
    val matches = options.filter { option -> option.label == value }
    if (matches.size > 1) {
        throw ValidationException("Excel第${rowNumber}行：$title 的字典标签 '$value' 对应多个值")
    }
    return matches.singleOrNull()?.value ?: value
}

internal fun SystemUserExcelCatalog.departmentIds(rawValue: String, rowNumber: Int): List<Long> =
    associationIds(rawValue, rowNumber, DEPARTMENT_TITLE, departmentIdsByName)

internal fun SystemUserExcelCatalog.roleIds(rawValue: String, rowNumber: Int): List<Long> =
    associationIds(rawValue, rowNumber, ROLE_TITLE, roleIdsByName)

private fun SystemUserExcelCatalog.associationIds(
    rawValue: String,
    rowNumber: Int,
    title: String,
    idsByName: Map<String, List<Long>>,
): List<Long> {
    val names = rawValue.splitAssociationNames()
    if (names.isEmpty()) {
        throw ValidationException("Excel第${rowNumber}行：${title}不能为空")
    }
    return names.map { name ->
        idsByName[name]?.singleOrNull()
            ?: throw ValidationException("Excel第${rowNumber}行：$title 不存在或名称不唯一：$name")
    }
}

internal fun CrudExcelRawRow.toImportedSystemUser(
    catalog: SystemUserExcelCatalog,
    tenantId: Long?,
): SystemUser {
    val status = catalog.dictionaryValue(COMMON_STATUS_DICT, required(STATUS_TITLE), STATUS_TITLE, rowNumber)
        .toIntOrNull()
        ?: throw ValidationException("Excel第${rowNumber}行：$STATUS_TITLE 必须是有效字典值")
    if (status !in VALID_IMPORT_STATUSES) {
        throw ValidationException("Excel第${rowNumber}行：启用状态只能填写 0 或 1")
    }
    val sex = catalog.dictionaryValue(USER_SEX_DICT, required(SEX_TITLE), SEX_TITLE, rowNumber)
    val departmentIds = catalog.departmentIds(required(DEPARTMENT_TITLE), rowNumber)
    val roleIds = catalog.roleIds(required(ROLE_TITLE), rowNumber)
    return SystemUser {
        username = required(USERNAME_TITLE)
        realname = required(REALNAME_TITLE)
        mobile = required(MOBILE_TITLE)
        this.sex = sex
        idCard = required(ID_CARD_TITLE)
        workNo = optional(WORK_NO_TITLE)
        entryDate = required(ENTRY_DATE_TITLE).toUserImportDate(rowNumber)
        nation = required(NATION_TITLE)
        nativePlace = required(NATIVE_PLACE_TITLE)
        detailAddress = optional(DETAIL_ADDRESS_TITLE)
        this.status = status
        depts = departmentIds.map { departmentId -> SystemDept { id = departmentId } }
        roles = roleIds.map { roleId -> SystemRole { id = roleId } }
        this.tenantId = tenantId
    }
}

private fun SystemUser.toExportRow(
    sexOptions: Map<String, CrudExcelDictionaryOption>,
    statusOptions: Map<String, CrudExcelDictionaryOption>,
): Map<String, Any?> = mapOf(
    "username" to username,
    "realname" to realname,
    "mobile" to mobile,
    "sex" to sex?.let { value -> sexOptions[value]?.label ?: value },
    "idCard" to idCard,
    "workNo" to workNo,
    "entryDate" to entryDate,
    "nation" to nation,
    "nativePlace" to nativePlace,
    "address" to listOfNotNull(currentArea?.name, detailAddress).filter(String::isNotBlank).joinToString(""),
    "status" to (statusOptions[status.toString()]?.label ?: status),
    "departmentNames" to depts.mapNotNull(SystemDept::name).joinToString(),
    "roleNames" to roles.mapNotNull(SystemRole::name).joinToString(),
    "createTime" to createTime.format(EXCEL_DATE_TIME_FORMATTER),
    "remark" to remark,
)

private fun <E> List<E>.toIdsByName(
    name: (E) -> String?,
    id: (E) -> Long,
): Map<String, List<Long>> = mapNotNull { entity ->
    name(entity)?.trim()?.takeIf(String::isNotEmpty)?.let { value -> value to id(entity) }
}.groupBy({ (value, _) -> value }, { (_, entityId) -> entityId })

private fun String.splitAssociationNames(): List<String> = split(',', '，')
    .map(String::trim)
    .filter(String::isNotEmpty)
    .distinct()

private fun CrudExcelRawRow.required(title: String): String = values[title]
    ?.trim()
    ?.takeIf(String::isNotEmpty)
    ?: throw ValidationException("Excel第${rowNumber}行：${title}不能为空")

private fun CrudExcelRawRow.optional(title: String): String? =
    values[title]?.trim()?.takeIf(String::isNotEmpty)

private fun String.toUserImportDate(rowNumber: Int): LocalDate = runCatching {
    LocalDate.parse(this)
}.recoverCatching {
    LocalDate.parse(this, SLASH_DATE_FORMATTER)
}.getOrElse {
    throw ValidationException("Excel第${rowNumber}行：$ENTRY_DATE_TITLE 格式错误")
}

internal val SYSTEM_USER_IMPORT_COLUMNS = listOf(
    CrudExcelTemplateColumn(USERNAME_TITLE, true, "123***"),
    CrudExcelTemplateColumn(REALNAME_TITLE, true, "张三"),
    CrudExcelTemplateColumn(MOBILE_TITLE, true, "12345678***"),
    CrudExcelTemplateColumn(SEX_TITLE, true, "男/女"),
    CrudExcelTemplateColumn(ID_CARD_TITLE, true, "410***************"),
    CrudExcelTemplateColumn(WORK_NO_TITLE, example = "***"),
    CrudExcelTemplateColumn(ENTRY_DATE_TITLE, true, "2026/7/25"),
    CrudExcelTemplateColumn(NATION_TITLE, true, "汉"),
    CrudExcelTemplateColumn(NATIVE_PLACE_TITLE, true, "河南洛阳"),
    CrudExcelTemplateColumn(DETAIL_ADDRESS_TITLE, example = "河南省洛阳市洛龙区xxx"),
    CrudExcelTemplateColumn(STATUS_TITLE, true, "开启/关闭"),
    CrudExcelTemplateColumn(DEPARTMENT_TITLE, true, "设备部"),
    CrudExcelTemplateColumn(ROLE_TITLE, true, "[下拉选择]"),
)

private val VALID_IMPORT_STATUSES = setOf(0, 1)
private val SLASH_DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyy/M/d")
private val EXCEL_DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
