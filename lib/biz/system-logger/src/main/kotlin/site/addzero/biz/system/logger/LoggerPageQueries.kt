package site.addzero.biz.system.logger

import site.addzero.biz.system.logger.generated.dto.LoginLogPageRow
import site.addzero.biz.system.logger.generated.dto.OperateLogExtra
import site.addzero.biz.system.logger.generated.dto.OperateLogPageRow
import site.addzero.biz.system.logger.generated.constants.LoggerConstants.LOGIN_RESULT_DICT_TYPE

import site.addzero.biz.system.logger.generated.entity.*
import tools.jackson.databind.ObjectMapper
import org.koin.core.annotation.Single
import site.addzero.biz.system.SystemFoundationQueries
import site.addzero.biz.system.logger.generated.service.LoginLogService
import site.addzero.biz.system.logger.generated.service.OperateLogService
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.platformObjectMapper
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

interface LoggerPageQueries {
    suspend fun findOperateLogPage(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<OperateLogPageRow>

    suspend fun findLoginLogPage(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<LoginLogPageRow>
}

@Single
class LoggerPageQueriesImpl(
    private val loginService: LoginLogService,
    private val operateService: OperateLogService,
    private val foundationQueries: SystemFoundationQueries,
) : LoggerPageQueries {
    private val objectMapper = platformObjectMapper()

    override suspend fun findOperateLogPage(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<OperateLogPageRow> {
        val page = operateService.page(pageNo, pageSize, conditions)
        return PageResult(
            list = page.list.map { log -> log.toPageRow() },
            total = page.total,
        )
    }

    override suspend fun findLoginLogPage(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<LoginLogPageRow> {
        val page = loginService.page(pageNo, pageSize, conditions)
        val resultLabels = foundationQueries.findDictDataByType(LOGIN_RESULT_DICT_TYPE)
            .associate { item -> item.value to item.label }
        return PageResult(
            list = page.list.map { log ->
                LoginLogPageRow(
                    id = log.id,
                    username = log.username,
                    loginTime = log.createTime.format(LOGGER_MINUTE_FORMATTER),
                    loginIp = log.userIp.orEmpty(),
                    result = resultLabels[log.result.toString()] ?: log.result.toString(),
                )
            },
            total = page.total,
        )
    }

    private fun OperateLog.toPageRow(): OperateLogPageRow {
        val parsedExtra = extra?.let { value ->
            runCatching { objectMapper.readValue(value, OperateLogExtra::class.java) }.getOrNull()
        }
        return OperateLogPageRow(
            id = id,
            operateTime = operateTime(parsedExtra).format(LOGGER_MINUTE_FORMATTER),
            operator = operator(parsedExtra),
            subType = subType,
            type = type,
            action = action,
            extra = parsedExtra,
            userIp = userIp,
        )
    }
}

private fun OperateLog.operator(extra: OperateLogExtra?): Long? = when (extra?.operationType) {
    "create" -> creator?.id ?: userId
    "update" -> updater?.id ?: userId
    else -> userId ?: creator?.id ?: updater?.id
}

private fun OperateLog.operateTime(extra: OperateLogExtra?): LocalDateTime = when (extra?.operationType) {
    "update" -> updateTime ?: createTime
    else -> createTime
}

private val LOGGER_MINUTE_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
