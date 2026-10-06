package site.addzero.starter.iot

import io.ktor.server.testing.testApplication
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.iot.runtime.DeviceCollectionRuntime
import site.addzero.iot.runtime.DevicePushRuntime
import site.addzero.iot.simulation.SimulationRuntimeMaintenance
import java.util.concurrent.atomic.AtomicInteger

class IotLifecycleTest {
    @Test
    fun `采集接口随 Ktor 启动并在停止时取消`() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val cancelled = CompletableDeferred<Unit>()
        val calls = AtomicInteger()
        val runtime = object : DeviceCollectionRuntime {
            override suspend fun run() {
                calls.incrementAndGet()
                started.complete(Unit)
                try {
                    awaitCancellation()
                } finally {
                    cancelled.complete(Unit)
                }
            }
        }
        testApplication {
            application { CollectionStarter(runtime, TestRuntimeConfig).install(this) }
            startApplication()
            withTimeout(5000) { started.await() }
        }
        withTimeout(5000) { cancelled.await() }
        assertEquals(1, calls.get())
    }

    @Test
    fun `轮询关闭时推送接入接口仍随 Ktor 启动`() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val cancelled = CompletableDeferred<Unit>()
        val runtime = object : DevicePushRuntime {
            override suspend fun run() {
                started.complete(Unit)
                try {
                    awaitCancellation()
                } finally {
                    cancelled.complete(Unit)
                }
            }
        }
        testApplication {
            application { PushIngestionStarter(runtime, PollingDisabledConfig).install(this) }
            startApplication()
            withTimeout(5000) { started.await() }
        }
        withTimeout(5000) { cancelled.await() }
    }

    @Test
    fun `模拟器维护接口执行回收并在停机清理实例`() = runBlocking {
        val reaped = CompletableDeferred<Unit>()
        val shutdowns = AtomicInteger()
        val maintenance = object : SimulationRuntimeMaintenance {
            override suspend fun reap(): Int {
                reaped.complete(Unit)
                return 0
            }

            override suspend fun shutdown() {
                shutdowns.incrementAndGet()
            }
        }
        testApplication {
            application { SimulationStarter(maintenance, TestRuntimeConfig).install(this) }
            startApplication()
            withTimeout(5000) { reaped.await() }
        }
        assertEquals(1, shutdowns.get())
    }
}

private object PollingDisabledConfig : IotRuntimeConfigSpi {
    override val collectionEnabled = false
    override val pushIngestionEnabled = true
    override val collectionRetryDelayMillis = 10L
    override val simulatorEnabled = false
    override val simulatorReapIntervalMillis = 10L
    override val simulatorSerialBridgeExecutable = "unused"
}

private object TestRuntimeConfig : IotRuntimeConfigSpi {
    override val collectionEnabled = true
    override val pushIngestionEnabled = true
    override val collectionRetryDelayMillis = 10L
    override val simulatorEnabled = true
    override val simulatorReapIntervalMillis = 10L
    override val simulatorSerialBridgeExecutable = "unused"
}
