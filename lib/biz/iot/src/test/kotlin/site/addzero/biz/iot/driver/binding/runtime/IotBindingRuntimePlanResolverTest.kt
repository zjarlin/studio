package site.addzero.biz.iot.driver.binding.runtime

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import site.addzero.platform.web.platformObjectMapper
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.biz.iot.ingestion.ThingModelIngestionRuntime
import site.addzero.iot.driver.DriverTransport

class IotBindingRuntimePlanResolverTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `loads all scopes in two batch calls and keeps routes on different connections`() {
        val store = ExampleBindingStore(
            connections = listOf(connection(1, 10), connection(2, 100)),
            things = listOf(
                thing(id = 11, ownerNodeId = 10, connectionBindingId = 1),
                thing(id = 12, ownerNodeId = 100, connectionBindingId = 1),
                thing(id = 13, ownerNodeId = 100, connectionBindingId = 2),
            ),
        )
        val resolver = IotBindingRuntimePlanResolver(store)

        val plans = resolver.resolve(
            listOf(
                IotBindingScope(targetNodeId = 100, sourceNodeIds = listOf(10, 100)),
                IotBindingScope(targetNodeId = 200, sourceNodeIds = listOf(10, 200)),
            ),
        )

        assertEquals(1, store.connectionQueries)
        assertEquals(1, store.thingQueries)
        assertEquals(setOf(1L, 2L), plans.getValue(100).connections.keys)
        assertEquals(listOf(12L, 13L), plans.getValue(100).thingBindings.map(IotThingBindingRecord::id))
        assertEquals(listOf(11L), plans.getValue(200).thingBindings.map(IotThingBindingRecord::id))
    }

    @Test
    fun `rejects a thing binding that points outside its inherited connection scope`() {
        val store = ExampleBindingStore(
            connections = listOf(connection(1, 10)),
            things = listOf(thing(id = 11, ownerNodeId = 20, connectionBindingId = 1)),
        )
        val resolver = IotBindingRuntimePlanResolver(store)

        assertFailsWith<IllegalArgumentException> {
            resolver.resolve(listOf(IotBindingScope(targetNodeId = 20, sourceNodeIds = listOf(20))))
        }
    }

    @Test
    fun `converts persisted configuration before passing it to a client factory`() {
        val runtime = ThingModelIngestionRuntime(mapper)
        val catalog = DriverCatalog(emptyList(), emptyList(), runtime)
        val resolver = IotConnectionDescriptorResolver(catalog)
        val binding = connection(1, 10).copy(
            configuration = mapper.readTree(
                """{"transport":"mqtt","endpoint":"tcp://localhost:1883","options":{"qos":1}}""",
            ),
        )

        val descriptor = resolver.resolve(binding)

        assertEquals(DriverTransport.MQTT, descriptor.transport)
        assertEquals("tcp://localhost:1883", descriptor.configuration["endpoint"])
        assertEquals(mapOf("qos" to 1L), descriptor.configuration["options"])
    }

    private fun connection(id: Long, ownerNodeId: Long) = IotConnectionBindingRecord(
        id = id,
        ownerNodeId = ownerNodeId,
        revision = "1",
        capabilityKey = null,
        capabilityVersion = null,
        configuration = mapper.createObjectNode(),
    )

    private fun thing(id: Long, ownerNodeId: Long, connectionBindingId: Long) = IotThingBindingRecord(
        id = id,
        ownerNodeId = ownerNodeId,
        thingModelId = 50,
        connectionBindingId = connectionBindingId,
        capabilityKey = null,
        capabilityVersion = null,
        configuration = mapper.createObjectNode(),
    )
}

private class ExampleBindingStore(
    private val connections: List<IotConnectionBindingRecord>,
    private val things: List<IotThingBindingRecord>,
) : IotBindingStore {
    var connectionQueries = 0
    var thingQueries = 0

    override fun findConnections(ownerNodeIds: Set<Long>): List<IotConnectionBindingRecord> {
        connectionQueries += 1
        return connections.filter { binding -> binding.ownerNodeId in ownerNodeIds }
    }

    override fun findThingBindings(ownerNodeIds: Set<Long>): List<IotThingBindingRecord> {
        thingQueries += 1
        return things.filter { binding -> binding.ownerNodeId in ownerNodeIds }
    }
}
