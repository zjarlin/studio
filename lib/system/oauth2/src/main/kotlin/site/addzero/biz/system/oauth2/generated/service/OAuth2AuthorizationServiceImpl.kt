package site.addzero.biz.system.oauth2.generated.service

import site.addzero.biz.system.oauth2.util.buildAuthorizationCodeRedirect
import site.addzero.biz.system.oauth2.util.buildDeniedRedirect
import site.addzero.biz.system.oauth2.util.buildImplicitRedirect

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.ADMIN_USER_TYPE
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.APPROVAL_TIMEOUT_SECONDS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.AUTHORIZATION_CODE_TIMEOUT_SECONDS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.AUTH_LOGIN_BAD_CREDENTIALS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.AUTH_LOGIN_USER_DISABLED
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.DISABLED_CLIENT_STATUS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.ENABLED_USER_STATUS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_AUTHORIZATION_CODE
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_CLIENT_CREDENTIALS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_IMPLICIT
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_PASSWORD
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_REFRESH_TOKEN
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_CLIENT_DISABLED
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_CLIENT_NOT_EXISTS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_CLIENT_SECRET_INVALID
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_CODE_EXPIRED
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_CODE_NOT_EXISTS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_GRANT_CLIENT_ID_MISMATCH
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_GRANT_REDIRECT_URI_MISMATCH
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_GRANT_STATE_MISMATCH
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_GRANT_TYPE_UNSUPPORTED
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_REDIRECT_URI_INVALID
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_SCOPE_EXCEEDED
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.RESPONSE_TYPE_CODE
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.RESPONSE_TYPE_TOKEN
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.TOKEN_TYPE_BEARER
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.USER_INFO_DEPARTMENT_ID
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.USER_INFO_NICKNAME


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.oauth2.generated.entity.*
import site.addzero.biz.system.oauth2.generated.dto.*
import site.addzero.biz.system.oauth2.generated.service.OAuth2AuthorizationService
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.gt
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.service.PasswordHasher
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.depts
import site.addzero.biz.system.user.generated.entity.fetchBy
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.tenantId as systemUserTenantId
import site.addzero.biz.system.user.generated.entity.username as systemUsername
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import java.util.UUID

/**
 * 基于 Jimmer 的 OAuth2 对外授权服务。
 */
@Single
class OAuth2AuthorizationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val passwordHasher: PasswordHasher,
    private val clock: Clock = Clock.systemDefaultZone(),
) : OAuth2AuthorizationService {
    private val objectMapper = ObjectMapper()

    override suspend fun exchangeToken(
        credentials: OAuth2ClientCredentials,
        request: OAuth2TokenExchangeRequest,
    ): OAuth2AccessTokenResponse {
        val grantType = request.grantType.required("grant_type 不能为空")
        val scopes = parseScopes(request.scope)
        if (grantType == GRANT_REFRESH_TOKEN) {
            val attempt = transaction {
                refreshAccessToken(credentials, request, scopes)
            }
            val token = attempt ?: throw AuthenticationException("刷新令牌已过期")
            return token.toAccessTokenResponse(clock)
        }
        val token = transaction {
            val client = validateClient(
                clientId = credentials.clientId,
                clientSecret = credentials.clientSecret,
                grantType = grantType,
                scopes = scopes,
                redirectUri = request.redirectUri,
            )
            when (grantType) {
                GRANT_AUTHORIZATION_CODE -> grantAuthorizationCode(client, request)
                GRANT_PASSWORD -> grantPassword(client, request, scopes)
                GRANT_CLIENT_CREDENTIALS -> createToken(0L, ADMIN_USER_TYPE, null, client, scopes)
                else -> throw ValidationException("不支持该授权类型")
            }
        }
        return token.toAccessTokenResponse(clock)
    }

    override suspend fun revokeToken(
        credentials: OAuth2ClientCredentials,
        token: String,
    ): Boolean = transaction {
        val client = validateClient(credentials.clientId, credentials.clientSecret)
        val normalizedToken = token.required("访问令牌不能为空")
        val stored = getToken(normalizedToken) ?: return@transaction false
        if (stored.clientId != client.clientId) {
            return@transaction false
        }
        removeAccessToken(normalizedToken) != null
    }

    override suspend fun checkToken(
        credentials: OAuth2ClientCredentials,
        token: String,
    ): OAuth2TokenIntrospectionResponse = withContext(Dispatchers.IO) {
        validateClient(credentials.clientId, credentials.clientSecret)
        val normalizedToken = token.required("访问令牌不能为空")
        val stored = getToken(normalizedToken) ?: throw AuthenticationException("访问令牌不存在")
        if (stored.expiresTime.isBefore(now())) {
            throw AuthenticationException("访问令牌已过期")
        }
        stored.toIntrospectionResponse(clock)
    }

    override suspend fun findAuthorizationInfo(
        principal: LoginPrincipal,
        clientId: String,
    ): OAuth2AuthorizationInfo = withContext(Dispatchers.IO) {
        val client = validateClient(clientId)
        val approvedScopes = findApprovals(principal, client.clientId)
            .filter(OAuth2Approve::approved)
            .map(OAuth2Approve::scope)
            .toSet()
        val autoApproveScopes = client.autoApproveScopes.orEmpty().toSet()
        OAuth2AuthorizationInfo(
            client = OAuth2AuthorizationClient(client.name, client.logo),
            scopes = client.scopes.orEmpty().map { scope ->
                OAuth2ScopeApproval(scope, scope in approvedScopes || scope in autoApproveScopes)
            },
        )
    }

    override suspend fun authorize(
        principal: LoginPrincipal,
        request: OAuth2AuthorizationRequest,
    ): String? = transaction {
        val responseType = request.responseType.required("response_type 不能为空")
        val clientId = request.clientId.required("客户端编号不能为空")
        val redirectUri = request.redirectUri.required("重定向 URI 不能为空")
        val scopeApprovals = parseScopeApprovals(request.scope)
        val grantType = responseType.toGrantType()
        val client = validateClient(clientId, grantType = grantType, scopes = scopeApprovals.keys, redirectUri = redirectUri)
        if (request.autoApprove) {
            if (!checkPreApproval(principal, client, scopeApprovals.keys)) {
                return@transaction null
            }
        } else if (!saveApprovals(principal, client.clientId, scopeApprovals)) {
            return@transaction buildDeniedRedirect(redirectUri, responseType, request.state)
        }
        val approvedScopes = scopeApprovals.filterValues { approved -> approved }.keys.toList()
        if (grantType == GRANT_AUTHORIZATION_CODE) {
            val code = createAuthorizationCode(principal, client.clientId, approvedScopes, redirectUri, request.state)
            return@transaction buildAuthorizationCodeRedirect(redirectUri, code, request.state)
        }
        val token = createToken(
            userId = principal.userId,
            userType = ADMIN_USER_TYPE,
            tenantId = principal.tenantId,
            client = client,
            scopes = approvedScopes,
        )
        buildImplicitRedirect(
            redirectUri = redirectUri,
            token = token,
            expiresIn = token.expiresInSeconds(clock),
            state = request.state,
            additionalInformation = parseAdditionalInformation(client.additionalInformation),
        )
    }

    private fun grantAuthorizationCode(
        client: OAuth2Client,
        request: OAuth2TokenExchangeRequest,
    ): OAuth2TokenSnapshot {
        val authorizationCode = consumeAuthorizationCode(request.code.optionalTrim())
        if (authorizationCode.clientId != client.clientId) {
            throw BusinessException(OAUTH2_GRANT_CLIENT_ID_MISMATCH, "client_id 不匹配")
        }
        if (authorizationCode.redirectUri != request.redirectUri) {
            throw BusinessException(OAUTH2_GRANT_REDIRECT_URI_MISMATCH, "redirect_uri 不匹配")
        }
        if (authorizationCode.state.orEmpty() != request.state.orEmpty()) {
            throw BusinessException(OAUTH2_GRANT_STATE_MISMATCH, "state 不匹配")
        }
        return createToken(
            userId = authorizationCode.userId,
            userType = authorizationCode.userType,
            tenantId = authorizationCode.tenantId,
            client = client,
            scopes = authorizationCode.scopes.orEmpty(),
        )
    }

    private fun grantPassword(
        client: OAuth2Client,
        request: OAuth2TokenExchangeRequest,
        scopes: List<String>,
    ): OAuth2TokenSnapshot {
        val username = request.username.optionalTrim()
            ?: throw BusinessException(AUTH_LOGIN_BAD_CREDENTIALS, "登录失败，账号密码不正确")
        val user = sqlClient.createQuery(SystemUser::class) {
            where(table.systemUsername eq username)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()
            ?: throw BusinessException(AUTH_LOGIN_BAD_CREDENTIALS, "登录失败，账号密码不正确")
        val password = request.password
        if (password == null || !passwordHasher.matches(password, user.password)) {
            throw BusinessException(AUTH_LOGIN_BAD_CREDENTIALS, "登录失败，账号密码不正确")
        }
        if (user.status != ENABLED_USER_STATUS) {
            throw BusinessException(AUTH_LOGIN_USER_DISABLED, "登录失败，账号被禁用")
        }
        return createToken(user.id, ADMIN_USER_TYPE, user.tenantId, client, scopes)
    }

    private fun refreshAccessToken(
        credentials: OAuth2ClientCredentials,
        request: OAuth2TokenExchangeRequest,
        scopes: List<String>,
    ): OAuth2TokenSnapshot? {
        val normalizedToken = request.refreshToken.optionalTrim() ?: throw ValidationException("无效的刷新令牌")
        val stored = findRefreshToken(normalizedToken) ?: throw ValidationException("无效的刷新令牌")
        val client = validateClient(
            clientId = credentials.clientId,
            clientSecret = credentials.clientSecret,
            grantType = GRANT_REFRESH_TOKEN,
            scopes = scopes,
            redirectUri = request.redirectUri,
        )
        if (stored.clientId != client.clientId) {
            throw ValidationException("刷新令牌的客户端编号不正确")
        }
        removeAccessTokensByRefreshToken(normalizedToken)
        if (stored.expiresTime.isBefore(now())) {
            sqlClient.entities.delete(OAuth2RefreshToken::class, stored.id)
            return null
        }
        return createAccessToken(stored, client)
    }

    private fun validateClient(
        clientId: String?,
        clientSecret: String? = null,
        grantType: String? = null,
        scopes: Collection<String> = emptyList(),
        redirectUri: String? = null,
    ): OAuth2Client {
        val normalizedClientId = clientId.optionalTrim()
            ?: throw BusinessException(OAUTH2_CLIENT_NOT_EXISTS, "OAuth2 客户端不存在")
        val client = sqlClient.createQuery(OAuth2Client::class) {
            where(table.clientId eq normalizedClientId)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()
            ?: throw BusinessException(OAUTH2_CLIENT_NOT_EXISTS, "OAuth2 客户端不存在")
        if (client.status == DISABLED_CLIENT_STATUS) {
            throw BusinessException(OAUTH2_CLIENT_DISABLED, "OAuth2 客户端已禁用")
        }
        clientSecret?.let { secret ->
            if (client.secret != secret) {
                throw BusinessException(OAUTH2_CLIENT_SECRET_INVALID, "无效 client_secret: ******")
            }
        }
        grantType.optionalTrim()?.let { normalizedGrantType ->
            if (normalizedGrantType !in client.authorizedGrantTypes.orEmpty()) {
                throw BusinessException(OAUTH2_GRANT_TYPE_UNSUPPORTED, "不支持该授权类型")
            }
        }
        val requestedScopes = scopes.filter(String::isNotBlank).toSet()
        if (!client.scopes.orEmpty().containsAll(requestedScopes)) {
            throw BusinessException(OAUTH2_SCOPE_EXCEEDED, "授权范围过大")
        }
        redirectUri.optionalTrim()?.let { uri ->
            if (client.redirectUris.orEmpty().none(uri::startsWith)) {
                throw BusinessException(OAUTH2_REDIRECT_URI_INVALID, "无效 redirect_uri: $uri")
            }
        }
        return client
    }

    private fun checkPreApproval(
        principal: LoginPrincipal,
        client: OAuth2Client,
        requestedScopes: Collection<String>,
    ): Boolean {
        val scopes = requestedScopes.filter(String::isNotBlank).toSet()
        if (client.autoApproveScopes.orEmpty().containsAll(scopes)) {
            val expiresTime = now().plusSeconds(APPROVAL_TIMEOUT_SECONDS)
            scopes.forEach { scope -> saveApproval(principal, client.clientId, scope, true, expiresTime) }
            return true
        }
        val approvedScopes = findApprovals(principal, client.clientId)
            .filter(OAuth2Approve::approved)
            .map(OAuth2Approve::scope)
            .toSet()
        return approvedScopes.containsAll(scopes)
    }

    private fun saveApprovals(
        principal: LoginPrincipal,
        clientId: String,
        requestedScopes: Map<String, Boolean>,
    ): Boolean {
        if (requestedScopes.isEmpty()) {
            return true
        }
        val expiresTime = now().plusSeconds(APPROVAL_TIMEOUT_SECONDS)
        requestedScopes.forEach { (scope, approved) ->
            saveApproval(principal, clientId, scope, approved, expiresTime)
        }
        return requestedScopes.any { (_, approved) -> approved }
    }

    private fun findApprovals(principal: LoginPrincipal, clientId: String): List<OAuth2Approve> =
        sqlClient.createQuery(OAuth2Approve::class) {
            where(table.userId eq principal.userId)
            where(table.userType eq ADMIN_USER_TYPE)
            where(table.clientId eq clientId)
            where(table.expiresTime gt now())
            principal.tenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetchBy { allScalarFields() })
        }.execute()

    private fun saveApproval(
        principal: LoginPrincipal,
        clientId: String,
        scope: String,
        approved: Boolean,
        expiresTime: LocalDateTime,
    ) {
        val existing = sqlClient.createQuery(OAuth2Approve::class) {
            where(table.userId eq principal.userId)
            where(table.userType eq ADMIN_USER_TYPE)
            where(table.clientId eq clientId)
            where(table.scope eq scope)
            principal.tenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()
        val entity = OAuth2Approve {
            existing?.let { current -> id = current.id }
            tenantId = principal.tenantId
            userId = principal.userId
            userType = ADMIN_USER_TYPE
            this.clientId = clientId
            this.scope = scope
            this.approved = approved
            this.expiresTime = expiresTime
        }
        sqlClient.save(entity) {
            setMode(if (existing == null) SaveMode.INSERT_ONLY else SaveMode.UPDATE_ONLY)
        }
    }

    private fun createAuthorizationCode(
        principal: LoginPrincipal,
        clientId: String,
        scopes: List<String>,
        redirectUri: String,
        state: String?,
    ): String {
        val entity = OAuth2Code {
            tenantId = principal.tenantId
            userId = principal.userId
            userType = ADMIN_USER_TYPE
            code = generateTokenValue()
            this.clientId = clientId
            this.scopes = scopes
            expiresTime = now().plusSeconds(AUTHORIZATION_CODE_TIMEOUT_SECONDS)
            this.redirectUri = redirectUri
            this.state = state
        }
        return sqlClient.save(entity) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity.code
    }

    private fun consumeAuthorizationCode(code: String?): OAuth2Code {
        val normalizedCode = code ?: throw BusinessException(OAUTH2_CODE_NOT_EXISTS, "code 不存在")
        val authorizationCode = sqlClient.createQuery(OAuth2Code::class) {
            where(table.code eq normalizedCode)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()
            ?: throw BusinessException(OAUTH2_CODE_NOT_EXISTS, "code 不存在")
        if (authorizationCode.expiresTime.isBefore(now())) {
            throw BusinessException(OAUTH2_CODE_EXPIRED, "code 已过期")
        }
        sqlClient.entities.delete(OAuth2Code::class, authorizationCode.id)
        return authorizationCode
    }

    private fun createToken(
        userId: Long,
        userType: Int,
        tenantId: Long?,
        client: OAuth2Client,
        scopes: List<String>,
    ): OAuth2TokenSnapshot {
        val refreshToken = OAuth2RefreshToken {
            this.tenantId = tenantId ?: resolveTenantId(userId)
            this.userId = userId
            this.userType = userType
            this.clientId = client.clientId
            this.scopes = scopes
            this.refreshToken = generateTokenValue()
            expiresTime = now().plusSeconds(client.refreshTokenValiditySeconds.toLong())
        }
        val savedRefreshToken = sqlClient.save(refreshToken) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity
        return createAccessToken(savedRefreshToken, client)
    }

    private fun createAccessToken(
        refreshToken: OAuth2RefreshToken,
        client: OAuth2Client,
    ): OAuth2TokenSnapshot {
        val accessToken = OAuth2AccessToken {
            tenantId = refreshToken.tenantId
            userId = refreshToken.userId
            userType = refreshToken.userType
            userInfo = buildUserInfo(refreshToken.userId, refreshToken.userType)
            this.clientId = client.clientId
            scopes = refreshToken.scopes.orEmpty()
            this.refreshToken = refreshToken.refreshToken
            this.accessToken = generateTokenValue()
            expiresTime = now().plusSeconds(client.accessTokenValiditySeconds.toLong())
        }
        return sqlClient.save(accessToken) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity.toSnapshot()
    }

    private fun removeAccessToken(accessToken: String): OAuth2TokenSnapshot? {
        val stored = findAccessToken(accessToken) ?: return null
        val snapshot = stored.toSnapshot()
        sqlClient.entities.delete(OAuth2AccessToken::class, stored.id)
        findRefreshToken(stored.refreshToken)?.let { refreshToken ->
            sqlClient.entities.delete(OAuth2RefreshToken::class, refreshToken.id)
        }
        return snapshot
    }

    private fun removeAccessTokensByRefreshToken(refreshToken: String) {
        val ids = sqlClient.createQuery(OAuth2AccessToken::class) {
            where(table.refreshToken eq refreshToken)
            select(table.id)
        }.execute()
        if (ids.isNotEmpty()) {
            sqlClient.entities.deleteAll(OAuth2AccessToken::class, ids)
        }
    }

    private fun getToken(token: String): OAuth2TokenSnapshot? {
        findAccessToken(token)?.let { accessToken -> return accessToken.toSnapshot() }
        val refreshToken = findRefreshToken(token) ?: return null
        if (refreshToken.expiresTime.isBefore(now())) {
            return null
        }
        return refreshToken.toSnapshot(token)
    }

    private fun findAccessToken(accessToken: String): OAuth2AccessToken? =
        sqlClient.createQuery(OAuth2AccessToken::class) {
            where(table.accessToken eq accessToken)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()

    private fun findRefreshToken(refreshToken: String): OAuth2RefreshToken? =
        sqlClient.createQuery(OAuth2RefreshToken::class) {
            where(table.refreshToken eq refreshToken)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull()

    private fun buildUserInfo(userId: Long, userType: Int): Map<String, String> {
        if (userId <= 0 || userType != ADMIN_USER_TYPE) {
            return emptyMap()
        }
        val user = sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId eq userId)
            select(table.fetchBy {
                allScalarFields()
                depts { allScalarFields() }
            })
        }.execute().firstOrNull() ?: return emptyMap()
        return buildMap {
            user.nickname?.let { nickname -> put(USER_INFO_NICKNAME, nickname) }
            user.depts.firstOrNull()?.id?.let { departmentId ->
                put(USER_INFO_DEPARTMENT_ID, departmentId.toString())
            }
        }
    }

    private fun resolveTenantId(userId: Long): Long? {
        if (userId <= 0) {
            return null
        }
        return sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId eq userId)
            select(table.systemUserTenantId)
        }.execute().firstOrNull()
    }

    private fun parseScopeApprovals(scope: String?): Map<String, Boolean> {
        val value = scope.optionalTrim() ?: return emptyMap()
        return objectMapper.readValue(value, object : TypeReference<Map<String, Boolean>>() {})
    }

    private fun parseAdditionalInformation(value: String?): Map<String, Any?> {
        val text = value.optionalTrim() ?: return emptyMap()
        return objectMapper.readValue(text, object : TypeReference<Map<String, Any?>>() {})
    }

    private fun now(): LocalDateTime = LocalDateTime.now(clock)
}

private fun OAuth2AccessToken.toSnapshot(): OAuth2TokenSnapshot = OAuth2TokenSnapshot(
    accessToken = accessToken,
    refreshToken = refreshToken,
    userId = userId,
    userType = userType,
    clientId = clientId,
    scopes = scopes.orEmpty(),
    expiresTime = expiresTime,
    tenantId = tenantId,
)

private fun OAuth2RefreshToken.toSnapshot(accessToken: String): OAuth2TokenSnapshot =
    OAuth2TokenSnapshot(
        accessToken = accessToken,
        refreshToken = refreshToken,
        userId = userId,
        userType = userType,
        clientId = clientId,
        scopes = scopes.orEmpty(),
        expiresTime = expiresTime,
        tenantId = tenantId,
    )

private fun OAuth2TokenSnapshot.toAccessTokenResponse(clock: Clock): OAuth2AccessTokenResponse = OAuth2AccessTokenResponse(
    accessToken = accessToken,
    refreshToken = refreshToken,
    tokenType = TOKEN_TYPE_BEARER,
    expiresIn = expiresInSeconds(clock),
    scope = scopes.joinToString(" ").takeIf(String::isNotBlank),
)

internal fun OAuth2TokenSnapshot.expiresInSeconds(clock: Clock): Long =
    Duration.between(LocalDateTime.now(clock), expiresTime).seconds.coerceAtLeast(0)

private fun OAuth2TokenSnapshot.toIntrospectionResponse(clock: Clock): OAuth2TokenIntrospectionResponse =
    OAuth2TokenIntrospectionResponse(
        userId = userId,
        userType = userType,
        tenantId = tenantId,
        clientId = clientId,
        scopes = scopes,
        accessToken = accessToken,
        exp = expiresTime.atZone(clock.zone).toEpochSecond(),
    )

private fun String.toGrantType(): String = when (this) {
    RESPONSE_TYPE_CODE -> GRANT_AUTHORIZATION_CODE
    RESPONSE_TYPE_TOKEN -> GRANT_IMPLICIT
    else -> throw ValidationException("不支持该响应类型")
}

internal fun parseScopes(scope: String?): List<String> =
    scope.optionalTrim()?.split(Regex("\\s+"))?.filter(String::isNotBlank).orEmpty()

private fun String?.required(message: String): String = optionalTrim() ?: throw ValidationException(message)

private fun generateTokenValue(): String = UUID.randomUUID().toString().replace("-", "")
