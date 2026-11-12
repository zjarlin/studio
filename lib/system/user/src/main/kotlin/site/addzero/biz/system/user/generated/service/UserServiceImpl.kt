package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.constants.UserConstants.MAX_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.MIN_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_EMAIL_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_IMPORT_INIT_PASSWORD
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_IMPORT_LIST_IS_EMPTY
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_MOBILE_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_NOT_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_PASSWORD_FAILED
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_USERNAME_EXISTS
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.ast.mutation.AssociatedSaveMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.service.SystemUserService as SystemUserCrudService
import site.addzero.biz.system.user.generated.service.PasswordHasher
import site.addzero.biz.system.user.generated.service.UserImportCompletionPublisher
import site.addzero.biz.system.user.generated.service.UserService
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction

@Single
class UserServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val passwordHasher: PasswordHasher,
    private val userImportCompletionPublisher: UserImportCompletionPublisher,
    userService: SystemUserCrudService,
    private val callContextProvider: CallContextProvider,
) : UserService {
    private val context
        get() = callContextProvider.current
    private val responseFetcher: Fetcher<SystemUser> =
        userService.contract.createResponseFetcher(SystemUser::class)

    override suspend fun create(user: SystemUser): SystemUser = transaction {
        validateForSave(user, null)
        val prepared = user.withTenantScope().withPreparedPassword(original = null, passwordRequired = true)
        val saved = sqlClient.save(prepared) {
            setMode(SaveMode.INSERT_ONLY)
        }
        findResponseRequired(saved.modifiedEntity.id)
    }

    override suspend fun upsert(user: SystemUser): SystemUser = transaction {
        val id = user.loadedId()
        val original = id?.let(::findStoredRequired)
        validateForSave(user, id)
        val prepared = user.withTenantScope().withPreparedPassword(original, passwordRequired = original == null)
        val saved = sqlClient.save(prepared) {
            setMode(SaveMode.NON_IDEMPOTENT_UPSERT)
        }
        findResponseRequired(saved.modifiedEntity.id)
    }

    override suspend fun update(user: SystemUser): Int = transaction {
        val id = user.loadedId() ?: throw ValidationException("用户编号不能为空")
        val original = findStoredRequired(id)
        validateForSave(user, id)
        val prepared = user.withTenantScope().withPreparedPassword(original, passwordRequired = false)
        sqlClient.save(prepared) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount
    }

    override suspend fun findPage(query: UserPageQuery): PageResult<SystemUser> = withContext(Dispatchers.IO) {
        val departmentIds = query.deptId?.let(::findDepartmentTreeIds)
        val statement = sqlClient.createQuery(SystemUser::class) {
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            query.username.optionalTrim()?.let { value -> where(table.username ilike value) }
            query.mobile.optionalTrim()?.let { value -> where(table.mobile ilike value) }
            query.status?.let { value -> where(table.status eq value) }
            query.createTimeStart?.let { value -> where(table.createTime ge value) }
            query.createTimeEnd?.let { value -> where(table.createTime le value) }
            departmentIds?.let { ids -> where(table.depts { id valueIn ids }) }
            query.roleId?.let { roleId -> where(table.roles { id eq roleId }) }
            orderBy(table.id.desc())
            select(table.fetch(responseFetcher))
        }
        if (query.pageSize == -1) {
            val rows = statement.execute()
            return@withContext PageResult(rows, rows.size.toLong())
        }
        val page = statement.fetchPage(query.pageNo - 1, query.pageSize)
        PageResult(page.rows, page.totalRowCount)
    }

    override suspend fun findSimpleList(): List<SystemUser> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SystemUser::class) {
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            where(table.status eq ENABLED_STATUS)
            orderBy(table.id.asc())
            select(table.fetch(SIMPLE_USER_FETCHER))
        }.execute()
    }

    override suspend fun updatePassword(command: UserPasswordCommand): Boolean =
        transaction {
            val id = command.id ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")
            findStoredRequired(id)
            val rawPassword = command.password.requiredPassword()
            val entity = SystemUser {
                this.id = id
                password = passwordHasher.hash(rawPassword)
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            true
        }

    override suspend fun updateStatus(command: UserStatusCommand): Boolean =
        transaction {
            val id = command.id ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")
            findStoredRequired(id)
            val status = command.status ?: throw ValidationException("状态不能为空")
            if (status !in VALID_STATUSES) {
                throw ValidationException("状态只能是 0 或 1")
            }
            val entity = SystemUser {
                this.id = id
                this.status = status
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            true
        }

    override suspend fun findProfile(userId: Long): SystemUser? = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SystemUser::class) {
            where(table.id eq userId)
            // 「本人资料」不随被访问租户收窄：超管在侧边栏切到别的租户后，账号本身仍属于原租户，
            // 按 visitTenantId 过滤会查不到自己（接口回 data=null，前端读 avatar 直接崩）。
            // 查的不是当前登录人时仍保留租户约束，避免跨租户读到他人资料。
            if (!isSelf(userId)) {
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            }
            select(table.fetch(responseFetcher))
        }.execute().firstOrNull()
    }

    override suspend fun updateProfile(
        userId: Long,
        command: UserProfileUpdateCommand,
    ): Boolean =
        transaction {
            // 本人资料按用户编号定位（理由同 findProfile）；唯一性校验用账号自身所属租户，
            // 而不是被访问租户，否则切换租户后改资料会按错误的租户范围判重。
            val stored = findStoredByIdentity(userId)
            validateProfile(command)
            validateEmailUnique(userId, command.email.optionalTrim(), stored.tenantId)
            validateMobileUnique(userId, command.mobile.optionalTrim(), stored.tenantId)
            val entity = SystemUser {
                id = userId
                nickname = command.nickname.optionalTrim()
                email = command.email.optionalTrim()
                mobile = command.mobile.optionalTrim()
                sex = command.sex?.trim()?.takeIf(String::isNotEmpty)
                avatar = command.avatar.optionalTrim()
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            true
        }

    override suspend fun updateProfilePassword(
        userId: Long,
        command: UserProfileUpdatePasswordCommand,
    ): Boolean = transaction {
        val user = findStoredByIdentity(userId)
        val oldPassword = command.oldPassword.requiredPassword("旧密码不能为空")
        if (!passwordHasher.matches(oldPassword, user.password)) {
            throw BusinessException(USER_PASSWORD_FAILED, "用户密码校验失败")
        }
        val newPassword = command.newPassword.requiredPassword("新密码不能为空")
        val entity = SystemUser {
            id = userId
            password = passwordHasher.hash(newPassword)
        }
        sqlClient.save(entity) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        true
    }

    internal suspend fun importRows(
        rows: List<SystemUser>,
        updateSupport: Boolean,
        initialPassword: String?,
    ): Int {
        val affectedRowCount = transaction {
            if (rows.isEmpty()) {
                throw BusinessException(USER_IMPORT_LIST_IS_EMPTY, "导入用户数据不能为空！")
            }
            val rawInitialPassword = initialPassword?.trim()?.takeIf(String::isNotEmpty)
                ?: throw BusinessException(USER_IMPORT_INIT_PASSWORD, "初始密码不能为空")
            rawInitialPassword.requiredPassword("初始密码不能为空")
            val usernames = rows.map { row -> row.username.trim() }
            val duplicateUsername = usernames.groupingBy { username -> username }
                .eachCount()
                .entries
                .firstOrNull { (_, count) -> count > 1 }
                ?.key
            if (duplicateUsername != null) {
                throw ValidationException("Excel 中用户账号重复：$duplicateUsername")
            }
            val existingByUsername = sqlClient.createQuery(SystemUser::class) {
                where(table.username valueIn usernames.toSet())
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table)
            }.execute().associateBy(SystemUser::username)
            val preparedRows = rows.map { row ->
                val username = row.username.trim()
                val original = existingByUsername[username]
                if (original != null && !updateSupport) {
                    throw BusinessException(USER_USERNAME_EXISTS, "用户账号已经存在")
                }
                val identified = SystemUser(row) {
                    this.username = username
                    original?.id?.let { userId -> id = userId }
                    tenantId = context.visitTenantId
                    if (original == null) {
                        password = rawInitialPassword
                    }
                }
                validateForSave(identified, original?.id)
                identified.withPreparedPassword(original, passwordRequired = original == null)
            }
            sqlClient.saveEntities(preparedRows) {
                setMode(if (updateSupport) SaveMode.UPSERT else SaveMode.INSERT_ONLY)
                setAssociatedModeAll(AssociatedSaveMode.MERGE)
                setAssociatedMode(USER_DEPTS_PROP, AssociatedSaveMode.VIOLENTLY_REPLACE)
                setAssociatedMode(USER_ROLES_PROP, AssociatedSaveMode.VIOLENTLY_REPLACE)
            }.totalAffectedRowCount
        }
        userImportCompletionPublisher.publish(
            userImportCompletedNotification(
                operatorUserId = context.userId,
                tenantId = context.visitTenantId,
                importedUserCount = rows.size,
                updateSupport = updateSupport,
            ),
        )
        return affectedRowCount
    }

    private fun validateForSave(user: SystemUser, id: Long?) {
        val username = user.loadedString("username")?.trim()
            ?: throw ValidationException("用户账号不能为空")
        if (!USERNAME_PATTERN.matches(username)) {
            throw ValidationException("用户账号由 4-30 位数字、字母组成")
        }
        validateUsernameUnique(id, username)
        validateEmailUnique(id, user.loadedString("email").optionalTrim(), null)
        validateMobileUnique(id, user.loadedString("mobile").optionalTrim(), null)
        user.loadedString("nickname").validateMaxLength(30, "用户昵称长度不能超过30个字符")
        user.loadedString("realname").validateMaxLength(30, "真实姓名长度不能超过30个字符")
        user.loadedString("email").validateEmail()
        user.loadedString("idCard").validateIdCard()
        if (ImmutableObjects.isLoaded(user, "status") && user.status !in VALID_STATUSES) {
            throw ValidationException("状态只能是 0 或 1")
        }
    }

    private fun validateProfile(command: UserProfileUpdateCommand) {
        command.nickname.validateMaxLength(30, "用户昵称长度不能超过 30 个字符")
        command.email.validateMaxLength(50, "邮箱长度不能超过 50 个字符")
        command.email.validateEmail()
        command.mobile.optionalTrim()?.let { mobile ->
            if (mobile.length != 11) {
                throw ValidationException("手机号长度必须 11 位")
            }
        }
        command.avatar.optionalTrim()?.let { avatar ->
            if (!avatar.isValidAvatarUrlReference()) {
                throw ValidationException("头像地址格式不正确")
            }
        }
    }

    private fun validateUsernameUnique(id: Long?, username: String) {
        val existing = sqlClient.createQuery(SystemUser::class) {
            where(table.username eq username)
            id?.let { userId -> where(table.id ne userId) }
            select(table.id)
        }.execute().firstOrNull()
        if (existing != null) {
            throw BusinessException(USER_USERNAME_EXISTS, "用户账号已经存在")
        }
    }

    private fun validateEmailUnique(id: Long?, email: String?, tenantId: Long?) {
        if (email == null) {
            return
        }
        val existing = sqlClient.createQuery(SystemUser::class) {
            where(table.email eq email)
            id?.let { userId -> where(table.id ne userId) }
            tenantId?.let { value -> where(table.tenantId eq value) }
            select(table.id)
        }.execute().firstOrNull()
        if (existing != null) {
            throw BusinessException(USER_EMAIL_EXISTS, "邮箱已经存在")
        }
    }

    private fun validateMobileUnique(id: Long?, mobile: String?, tenantId: Long?) {
        if (mobile == null) {
            return
        }
        val existing = sqlClient.createQuery(SystemUser::class) {
            where(table.mobile eq mobile)
            id?.let { userId -> where(table.id ne userId) }
            tenantId?.let { value -> where(table.tenantId eq value) }
            select(table.id)
        }.execute().firstOrNull()
        if (existing != null) {
            throw BusinessException(USER_MOBILE_EXISTS, "手机号已经存在")
        }
    }

    private fun findDepartmentTreeIds(rootId: Long): Set<Long> {
        val result = sqlClient.createQuery(SystemDept::class) {
            where(table.id eq rootId)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.id)
        }.execute().toCollection(linkedSetOf())
        var frontier = result.toSet()
        while (frontier.isNotEmpty()) {
            val children = sqlClient.createQuery(SystemDept::class) {
                where(table.parentId valueIn frontier)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table.id)
            }.execute()
            frontier = children.filter(result::add).toSet()
        }
        return result
    }

    private fun findResponseRequired(id: Long): SystemUser =
        sqlClient.createQuery(SystemUser::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(responseFetcher))
        }.execute().firstOrNull() ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")

    /** 传入的编号是不是当前登录人自己。 */
    private fun isSelf(userId: Long): Boolean = context.userId == userId

    /**
     * 身份类操作（本人资料读写、改密）取当前登录人的行：不受被访问租户限制。
     *
     * 租户切换只决定「看/管哪个租户的数据」，不能用来判定「我是谁」；
     * 管理类接口（改密、改状态、导入、分页）仍走 findStoredRequired 保留租户约束。
     */
    private fun findStoredByIdentity(id: Long): SystemUser =
        sqlClient.createQuery(SystemUser::class) {
            where(table.id eq id)
            if (!isSelf(id)) {
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            }
            select(table)
        }.execute().firstOrNull() ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")

    private fun findStoredRequired(id: Long): SystemUser =
        sqlClient.createQuery(SystemUser::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table)
        }.execute().firstOrNull() ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")

    private fun SystemUser.withTenantScope(): SystemUser {
        val scopeTenantId = context.visitTenantId ?: return this
        return SystemUser(this) {
            tenantId = scopeTenantId
        }
    }

    private fun SystemUser.withPreparedPassword(original: SystemUser?, passwordRequired: Boolean): SystemUser {
        if (!ImmutableObjects.isLoaded(this, "password")) {
            if (passwordRequired) {
                throw ValidationException("密码不能为空")
            }
            return this
        }
        val rawPassword = password.requiredPassword()
        if (original != null && rawPassword == original.password) {
            return this
        }
        return SystemUser(this) {
            password = passwordHasher.hash(rawPassword)
        }
    }
}

private fun SystemUser.loadedId(): Long? =
    if (ImmutableObjects.isLoaded(this, "id")) id else null

private fun SystemUser.loadedString(propertyName: String): String? =
    if (ImmutableObjects.isLoaded(this, propertyName)) {
        ImmutableObjects.get(this, propertyName) as? String
    } else {
        null
    }

private fun String?.requiredPassword(message: String = "密码不能为空"): String {
    val password = optionalTrim() ?: throw ValidationException(message)
    if (password.length !in MIN_PASSWORD_LENGTH..MAX_PASSWORD_LENGTH) {
        throw ValidationException("密码长度为 4-16 位")
    }
    return password
}

private fun String?.validateMaxLength(maxLength: Int, message: String) {
    if (optionalTrim()?.length?.let { length -> length > maxLength } == true) {
        throw ValidationException(message)
    }
}

private fun String?.validateEmail() {
    val email = optionalTrim() ?: return
    if (email.length > 50) {
        throw ValidationException("邮箱长度不能超过 50 个字符")
    }
    if (!EMAIL_PATTERN.matches(email)) {
        throw ValidationException("邮箱格式不正确")
    }
}

private fun String?.validateIdCard() {
    val idCard = optionalTrim() ?: return
    if (idCard.length != 18) {
        throw ValidationException("身份证号长度必须为 18 位")
    }
    if (!ID_CARD_PATTERN.matches(idCard)) {
        throw ValidationException("身份证号前 17 位必须为数字，末位必须为数字或 X（不区分大小写）")
    }
}

private val VALID_STATUSES = setOf(0, 1)
private val USERNAME_PATTERN = Regex("^[a-zA-Z0-9]{4,30}$")
private val EMAIL_PATTERN = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
private val ID_CARD_PATTERN = Regex("^\\d{17}[\\dXx]$")
private val SYSTEM_USER_TYPE = ImmutableType.get(SystemUser::class.java)
private val USER_DEPTS_PROP = SYSTEM_USER_TYPE.props.getValue("depts")
private val USER_ROLES_PROP = SYSTEM_USER_TYPE.props.getValue("roles")
private val SIMPLE_USER_FETCHER = newFetcher(SystemUser::class).by {
    realname()
    nickname()
    depts {
        name()
    }
}
