package site.addzero.biz.iot.scada

import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.CallContextProvider
import site.addzero.studio.scada.runtime.ScadaEvaluator

/** 租户配置持久化后独立运行；多个 JVM 使用短租约争抢，配置变化丢弃在途结果。 */
@Single
class ScadaVariableRuntime(
    private val store: ScadaRuntimeStore,
    private val telemetry: TelemetryQueries,
    private val evaluator: ScadaEvaluator,
    private val context: CallContextProvider,
    /** 接口变量按租户运行周期预取一次；求值器只消费快照，不发请求。 */
    private val apiSampler: ScadaApiVariableSampler,
) {
    private val logger = LoggerFactory.getLogger(javaClass)
    private val permits = Semaphore(4)

    suspend fun run() {
        while (currentCoroutineContext().isActive) {
            try {
                cycle()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                logger.error("画面变量调度失败", error)
            }
            delay(250)
        }
    }

    suspend fun cycle() = withContext(Dispatchers.IO) {
        supervisorScope {
            store.due(System.currentTimeMillis()).map { tenant ->
                async {
                    permits.withPermit {
                        val claim = store.claim(tenant, System.currentTimeMillis()) ?: return@withPermit
                        evaluate(claim)
                    }
                }
            }.awaitAll()
        }
        Unit
    }

    private suspend fun evaluate(claim: ScadaRuntimeClaim) {
        var failure: String? = null
        val values = try {
            val (observations, apiValues) = context.withCallContext(null, claim.tenantId) {
                observations(claim) to apiSampler.sample(claim.assets)
            }
            val input = assemblyMapper.writeValueAsString(
                mapOf(
                    "assets" to claim.assets,
                    "observations" to observations,
                    "apis" to apiValues,
                    "now" to System.currentTimeMillis(),
                ),
            )
            val output = evaluator.evaluate(input)
            assemblyMapper.readValue(output, Array<ScadaVariableReading>::class.java).toList()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            failure = (error.message ?: error.javaClass.simpleName).take(2000)
            claim.assets.filter { it.kind == "VARIABLE" }.map {
                ScadaVariableReading(it.id, it.code, it.name, null, "BAD", System.currentTimeMillis(), failure)
            }
        }
        store.complete(claim, values, failure, System.currentTimeMillis())
    }

    private fun observations(claim: ScadaRuntimeClaim): Map<String, List<ObservationSample>> {
        val allowed = store.devices(claim)
        val deviceIds = claim.assets.filter { it.kind == "VARIABLE" && it.content["source"] == "DEVICE" }
            .mapNotNull { it.content["deviceId"] as? String }.toSet()
        return deviceIds.associateWith { id ->
            if (id !in allowed) emptyList() else telemetry.latest(AssemblyOwner(AssemblyKind.DEVICE, id))
        }
    }
}
