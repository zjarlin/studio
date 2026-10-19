package site.addzero.biz.iot.scada

import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.CallContextProvider
import site.addzero.studio.scada.runtime.ScadaEvaluator

/** 项目配置持久化后独立运行；多个 JVM 使用短租约争抢，配置变化丢弃在途结果。 */
@Single
class ScadaVariableRuntime(
    private val store: ScadaRuntimeStore,
    private val telemetry: TelemetryQueries,
    private val evaluator: ScadaEvaluator,
    private val context: CallContextProvider,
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
                logger.error("组态变量调度失败", error)
            }
            delay(250)
        }
    }

    suspend fun cycle() = withContext(Dispatchers.IO) {
        supervisorScope {
            store.due(System.currentTimeMillis()).map { (project, tenant) ->
                async {
                    permits.withPermit {
                        val claim = store.claim(project, tenant, System.currentTimeMillis()) ?: return@withPermit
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
            val observations = context.withCallContext(null, claim.tenantId) { observations(claim) }
            val input = assemblyMapper.writeValueAsString(mapOf("assets" to claim.assets, "observations" to observations, "now" to System.currentTimeMillis()))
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
