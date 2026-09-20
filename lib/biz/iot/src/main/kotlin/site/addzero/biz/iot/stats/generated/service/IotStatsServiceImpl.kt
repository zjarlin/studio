package site.addzero.biz.iot.stats.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.stats.*



import site.addzero.biz.iot.product.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.between
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.value
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.by
import site.addzero.biz.iot.device.generated.entity.categories
import site.addzero.biz.iot.device.generated.entity.deviceStatus
import site.addzero.biz.iot.device.generated.entity.latitude
import site.addzero.biz.iot.device.generated.entity.longitude
import site.addzero.biz.iot.device.generated.entity.onlineTime
import site.addzero.biz.iot.device.generated.entity.product
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.product.generated.entity.devices
import site.addzero.biz.iot.product.generated.entity.state
import site.addzero.biz.iot.stats.generated.dto.DeviceStatusCountView
import site.addzero.biz.iot.stats.generated.dto.IotDashboardStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageTrendRow
import site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceStatusCounts
import site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotStatsOverviewOutput
import site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput
import site.addzero.biz.iot.stats.generated.dto.IotStatsTimeRange
import site.addzero.biz.iot.stats.generated.service.IotHomeStatsService
import site.addzero.biz.iot.stats.generated.service.IotStatsService
import java.sql.Timestamp
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** 基于 Jimmer 与 JDBC 聚合查询的 IoT 仪表盘统计服务。 */
@Single
class IotStatsServiceImpl(
    private val sqlClient: KSqlClient,
    private val dataSource: HikariDataSource,
) : IotStatsService, IotHomeStatsService {
    override suspend fun dashboard(
        startTime: Long?,
        endTime: Long?,
    ): IotDashboardStatsOutput = withContext(Dispatchers.IO) {
        val range = resolveTrendRange(startTime, endTime)
        val overview = overviewSync()
        IotDashboardStatsOutput(
            product = overview.product,
            device = overview.device,
            online = overview.online,
            message = overview.message,
            messageTrend = messageTrendSync(range.start, range.end),
            deviceDistribution = deviceDistributionSync(),
        )
    }

    override suspend fun overview(): IotStatsOverviewOutput = withContext(Dispatchers.IO) {
        overviewSync()
    }

    override suspend fun getDeviceStatusCount(): DeviceStatusCountView =
        withContext(Dispatchers.IO) {
            val counts = deviceStatusCounts()
            DeviceStatusCountView(
                total = counts.totalCount,
                state0 = counts.unknownCount,
                state1 = counts.onlineCount,
                state2 = counts.offlineCount,
                state3 = counts.heartbeatLostCount,
                state4 = counts.dataAbnormalCount,
            )
        }

    override suspend fun messageTrend(
        startTime: Long?,
        endTime: Long?,
    ): List<IotStatsTimePointOutput> = withContext(Dispatchers.IO) {
        val range = resolveTrendRange(startTime, endTime)
        messageTrendSync(range.start, range.end)
    }

    override suspend fun deviceDistribution(): List<IotDeviceDistributionPointOutput> = withContext(Dispatchers.IO) {
        deviceDistributionSync()
    }

    private fun overviewSync(): IotStatsOverviewOutput {
        val deviceStats = deviceStats()
        return IotStatsOverviewOutput(
            product = productStats(),
            device = deviceStats,
            online = IotOnlineStatsOutput(
                currentOnlineCount = deviceStats.onlineCount,
                yesterdayOnlineCount = countYesterdayOnline(),
            ),
            message = deviceMessageStats(),
        )
    }

    private fun productStats(): IotProductStatsOutput = IotProductStatsOutput(
        totalCount = countProductsByState(null),
        normalCount = countProductsByState(PRODUCT_STATE_NORMAL),
        disabledCount = countProductsByState(PRODUCT_STATE_DISABLED),
    )

    private fun deviceStats(): IotDeviceStatsOutput {
        val counts = deviceStatusCounts()
        return IotDeviceStatsOutput(
            totalCount = counts.totalCount,
            onlineCount = counts.onlineCount,
            offlineCount = counts.offlineCount,
            abnormalCount = counts.heartbeatLostCount + counts.dataAbnormalCount,
            unknownCount = counts.unknownCount,
        )
    }

    private fun deviceStatusCounts(): IotDeviceStatusCounts {
        val rows = sqlClient.createQuery(IotDevice::class) {
            groupBy(table.deviceStatus)
            select(table.deviceStatus, count(table))
        }.execute()
        val countByStatus = rows.associate { row -> row._1 to row._2 }
        val totalCount = countByStatus.values.sum()
        val onlineCount = countByStatus[DEVICE_ONLINE] ?: 0L
        val offlineCount = countByStatus[DEVICE_OFFLINE] ?: 0L
        val heartbeatLostCount = countByStatus[DEVICE_HEARTBEAT_LOST] ?: 0L
        val dataAbnormalCount = countByStatus[DEVICE_DATA_ABNORMAL] ?: 0L
        val knownCount = onlineCount + offlineCount + heartbeatLostCount + dataAbnormalCount
        return IotDeviceStatusCounts(
            totalCount = totalCount,
            onlineCount = onlineCount,
            offlineCount = offlineCount,
            heartbeatLostCount = heartbeatLostCount,
            dataAbnormalCount = dataAbnormalCount,
            unknownCount = (totalCount - knownCount).coerceAtLeast(0),
        )
    }

    private fun deviceMessageStats(): IotDeviceMessageStatsOutput {
        val now = LocalDateTime.now()
        val todayStart = LocalDate.now().atStartOfDay()
        val monthStart = LocalDate.now().withDayOfMonth(1).atStartOfDay()
        return IotDeviceMessageStatsOutput(
            todayCount = countDeviceMessages(todayStart, now),
            monthCount = countDeviceMessages(monthStart, now),
        )
    }

    private fun deviceDistributionSync(): List<IotDeviceDistributionPointOutput> =
        sqlClient.createQuery(IotDevice::class) {
            where(table.longitude.isNotNull())
            where(table.latitude.isNotNull())
            select(table.fetch(DEVICE_DISTRIBUTION_FETCHER))
        }.execute().mapNotNull { device ->
            val longitude = device.longitude ?: return@mapNotNull null
            val latitude = device.latitude ?: return@mapNotNull null
            IotDeviceDistributionPointOutput(
                id = device.id,
                name = device.name,
                deviceKey = device.deviceKey,
                productId = device.product?.id,
                productName = device.product?.name,
                categoryIds = device.categories.map { category -> category.id },
                categoryNames = device.categories.mapNotNull { category -> category.name },
                longitude = longitude,
                latitude = latitude,
                address = device.address,
            )
        }

    private fun countProductsByState(state: Int?): Long =
        sqlClient.createQuery(IotProduct::class) {
            state?.let { value -> where(table.state eq value) }
            select(count(table, distinct = true))
        }.execute().firstOrNull() ?: 0L

    private fun countYesterdayOnline(): Long {
        val todayStart = LocalDate.now().atStartOfDay()
        val yesterdayStart = todayStart.minusDays(1)
        return sqlClient.createQuery(IotDevice::class) {
            where(table.onlineTime.between(value(yesterdayStart), value(todayStart)))
            select(count(table))
        }.execute().firstOrNull() ?: 0L
    }

    private fun countDeviceMessages(
        startTime: LocalDateTime,
        endTime: LocalDateTime,
    ): Long = dataSource.connection.use { connection ->
        connection.prepareStatement(COUNT_DEVICE_MESSAGES_SQL).use { statement ->
            statement.setTimestamp(1, Timestamp.valueOf(startTime))
            statement.setTimestamp(2, Timestamp.valueOf(endTime))
            statement.executeQuery().use { result ->
                if (result.next()) result.getLong(1) else 0L
            }
        }
    }

    private fun messageTrendSync(
        startTime: LocalDateTime,
        endTime: LocalDateTime,
    ): List<IotStatsTimePointOutput> {
        if (!startTime.isBefore(endTime)) {
            return emptyList()
        }
        val bucket = resolveBucket(startTime, endTime)
        val countByBucket = queryMessageTrend(startTime, endTime, bucket)
            .associate { row -> bucket.truncate(row.time) to row.count }
        return generateSequence(bucket.truncate(startTime)) { time -> time.plus(1, bucket.unit) }
            .takeWhile { time -> time.isBefore(endTime) }
            .map { time -> IotStatsTimePointOutput(time.toEpochMillis(), countByBucket[time] ?: 0L) }
            .toList()
    }

    private fun queryMessageTrend(
        startTime: LocalDateTime,
        endTime: LocalDateTime,
        bucket: IotStatsTrendBucket,
    ): List<IotDeviceMessageTrendRow> = dataSource.connection.use { connection ->
        val sql = MESSAGE_TREND_SQL.replace(BUCKET_PLACEHOLDER, bucket.sqlPart)
        connection.prepareStatement(sql).use { statement ->
            statement.setTimestamp(1, Timestamp.valueOf(startTime))
            statement.setTimestamp(2, Timestamp.valueOf(endTime))
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) {
                        add(
                            IotDeviceMessageTrendRow(
                                time = result.getTimestamp("bucket_time").toLocalDateTime(),
                                count = result.getLong("message_count"),
                            ),
                        )
                    }
                }
            }
        }
    }
}

private fun resolveTrendRange(startTime: Long?, endTime: Long?): IotStatsTimeRange {
    val now = LocalDateTime.now()
    val end = endTime?.toLocalDateTime() ?: now
    val start = startTime?.toLocalDateTime() ?: end.minusHours(1)
    return IotStatsTimeRange(start, end)
}

private fun resolveBucket(startTime: LocalDateTime, endTime: LocalDateTime): IotStatsTrendBucket {
    val duration = Duration.between(startTime, endTime)
    return when {
        duration <= Duration.ofHours(3) -> IotStatsTrendBucket.MINUTE
        duration <= Duration.ofDays(2) -> IotStatsTrendBucket.HOUR
        else -> IotStatsTrendBucket.DAY
    }
}

private fun Long.toLocalDateTime(): LocalDateTime =
    Instant.ofEpochMilli(this).atZone(ZoneId.systemDefault()).toLocalDateTime()

private fun LocalDateTime.toEpochMillis(): Long = atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

private enum class IotStatsTrendBucket(
    val sqlPart: String,
    val unit: ChronoUnit,
) {
    MINUTE("minute", ChronoUnit.MINUTES),
    HOUR("hour", ChronoUnit.HOURS),
    DAY("day", ChronoUnit.DAYS),
    ;

    fun truncate(time: LocalDateTime): LocalDateTime = time.truncatedTo(unit)
}

private const val PRODUCT_STATE_NORMAL = 0
private const val PRODUCT_STATE_DISABLED = 1
private const val DEVICE_ONLINE = "ONLINE"
private const val DEVICE_OFFLINE = "OFFLINE"
private const val DEVICE_HEARTBEAT_LOST = "HEARTBEAT_LOST"
private const val DEVICE_DATA_ABNORMAL = "DATA_ABNORMAL"
private const val BUCKET_PLACEHOLDER = "__BUCKET__"
private const val COUNT_DEVICE_MESSAGES_SQL = """
    select count(*)
    from iot_device_data data
    where data.upload_time >= ?
      and data.upload_time < ?
"""
private const val MESSAGE_TREND_SQL = """
    select date_trunc('__BUCKET__', data.upload_time) as bucket_time,
           count(*) as message_count
    from iot_device_data data
    where data.upload_time >= ?
      and data.upload_time < ?
    group by bucket_time
    order by bucket_time
"""
private val DEVICE_DISTRIBUTION_FETCHER: Fetcher<IotDevice> = newFetcher(IotDevice::class).by {
    allScalarFields()
    product { allScalarFields() }
    categories { allScalarFields() }
}
