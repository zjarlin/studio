package site.addzero.biz.iot.collection

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.ingestion.PollingConfigurationParser
import site.addzero.iot.polling.DeviceReader
import site.addzero.platform.persistence.PostgresAdvisoryLock
import java.time.Instant

@Single
class CollectionRuntime(
    private val store: CollectionStore,
    private val reader: DeviceReader,
    private val advisoryLock: PostgresAdvisoryLock,
) {
    private val permits = Semaphore(4)
    private val logger = LoggerFactory.getLogger(javaClass)

    suspend fun tick() = withContext(Dispatchers.IO) {
        advisoryLock.tryExecute("iot.collection.poll") {
            coroutineScope {
                store.dueBindings().map { binding ->
                    async {
                        permits.withPermit {
                            try {
                                collect(binding)
                            } catch (error: CancellationException) {
                                throw error
                            } catch (error: Exception) {
                                logger.error("设备采集持久化失败", error)
                            }
                        }
                    }
                }.awaitAll()
            }
        }
        Unit
    }

    private suspend fun collect(binding: CollectionBinding) {
        val batch = try {
            val config = PollingConfigurationParser.parse(binding.configuration)
            val readings = reader.read(config)
            val now = Instant.now()
            // 坏点逐点如实记录；只有「一个点都没读到」才算本轮失败并加重退避，
            // 否则现场网关稳定丢一块就会让整轮越退越慢。
            val error = readings.firstOrNull { it.quality != "OK" }?.error
            val healthy = readings.count { it.quality == "OK" }
            val interval = if (healthy > 0) config.intervalMillis else retryDelay(binding.failures, config.intervalMillis)
            CollectionBatch(now, readings, now.plusMillis(interval), error)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            val now = Instant.now()
            // Do not persist exception messages containing connection-string credentials.
            CollectionBatch(now, emptyList(), now.plusMillis(retryDelay(binding.failures, 5000)), "设备连接或读取失败（${error.javaClass.simpleName}），请检查地址、协议和设备状态")
        }
        store.append(binding, batch)
    }
}

internal fun retryDelay(failures: Int, intervalMillis: Long): Long =
    maxOf(intervalMillis, minOf(60_000L, 1000L shl (failures + 1).coerceIn(1, 6)))
