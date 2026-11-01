package site.addzero.biz.iot.inspection
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeApiContract
import site.addzero.biz.iot.runtimeModelContract

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan
import site.addzero.biz.iot.inspection.route.generated.entity.IotPatrolRoute

class LowcodeIotInspectionGenerationTest {
    @Test
    fun `patrol plan supplies create defaults for system fields`() {
        val type = ImmutableType.get(IotPatrolPlan::class.java)

        assertEquals(0, type.props.getValue("deleted").defaultValueRef.value)
        assertEquals(0, type.props.getValue("status").defaultValueRef.value)
    }

    @Test
    fun `patrol route supplies create defaults for system fields`() {
        val type = ImmutableType.get(IotPatrolRoute::class.java)

        assertEquals(0, type.props.getValue("deleted").defaultValueRef.value)
        assertEquals(0, type.props.getValue("status").defaultValueRef.value)
    }

    @Test
    fun `generates inspection CRUD contracts from model KDoc`() {
        val point = runtimeModelContract("iotPatrolPoint")
        val route = runtimeModelContract("iotPatrolRoute")
        val plan = runtimeModelContract("iotPatrolPlan")
        val task = runtimeModelContract("iotPatrolTask")

        assertEquals("IoT 巡检点。\n\n巡检点是巡检的最小执行单元，可被多条巡检路线引用。", point.modelDescription)
        assertEquals("巡检点名称。", point.properties.first { property -> property.name == "pointName" }.description)
        assertEquals("路线上的巡检点。", route.properties.first { property -> property.name == "routePoints" }.description)
        assertEquals("计划名称。", plan.properties.first { property -> property.name == "planName" }.description)
        assertTrue(plan.properties.single { property -> property.name == "id" }.identifier)
        assertTrue(
            plan.properties
                .filter { property -> property.name in setOf("createTime", "updateTime", "creator", "updater") }
                .none { property -> property.updateWritable },
        )
        assertFalse(task.properties.any { property -> property.name in setOf("status", "taskNo") })
        assertTrue(task.properties.any { property -> property.name == "workOrderStatus" })
        assertTrue(task.properties.any { property -> property.name == "orderNo" })

        listOf(point, route, plan, task).forEach { contract ->
            assertTrue("CREATE" in contract.enabledOperations)
            assertTrue("UPSERT" in contract.enabledOperations)
            assertTrue("GET" in contract.enabledOperations)
            assertTrue("UPDATE" in contract.enabledOperations)
        }
        assertTrue("PAGE" in task.enabledOperations)
        assertTrue("PAGE" in point.enabledOperations)
        assertTrue("PAGE" in route.enabledOperations)
        assertTrue("PAGE" in plan.enabledOperations)
        assertEquals("iotPatrolPlan", plan.modelCode)
        val expectedOperationCodes = mapOf(
            point to emptySet(),
            route to emptySet(),
            plan to setOf("generatePatrolTask"),
            task to setOf(
                "completePatrolTask",
                "patrolTaskStatistics",
                "startPatrolTask",
            ),
        )
        expectedOperationCodes.forEach { (contract, operationCodes) ->
            assertEquals(operationCodes, contract.customOperations.map { operation -> operation.operationCode }.toSet())
            assertTrue(contract.customOperations.none { operation -> operation.isGenerated })
            assertTrue(contract.customOperations.none { operation -> "/inspection-domain/" in operation.path })
        }
        val routeExcel = checkNotNull(route.excel)
        assertEquals("巡检路线.xls", routeExcel.fileName)
        assertEquals("PatrolRouteDO导入模板.xls", routeExcel.templateFileName)
        assertEquals(listOf("remark", "status", "routeNo", "routeName"), routeExcel.importColumns.map { it.name })
        assertEquals(routeExcel.importColumns, routeExcel.exportColumns)
        val planExcel = checkNotNull(plan.excel)
        assertEquals("巡检计划.xls", planExcel.fileName)
        assertEquals("PatrolPlanDO导入模板.xls", planExcel.templateFileName)
        assertTrue(planExcel.exportColumns.any { column -> column.name == "handlerMobile" })
        assertEquals(planExcel.importColumns, planExcel.exportColumns)
        val startTime = planExcel.exportColumns.single { column -> column.name == "startTime" }
        assertEquals("string", startTime.type)
        assertEquals("time", startTime.format)
    }

    @Test
    fun `keeps ordinary inspection CRUD out of application contracts`() {
        val planApplication = runtimeApiContract("iotPatrolPlanApplication")
        val taskApplication = runtimeApiContract("iotPatrolTaskApplication")

        assertThrows(NoSuchElementException::class.java) {
            runtimeApiContract("iotPatrolPointApplication")
        }
        assertThrows(NoSuchElementException::class.java) {
            runtimeApiContract("iotPatrolRouteApplication")
        }
        assertEquals(setOf("generateTask"), planApplication.customOperations.map { it.operationCode }.toSet())
        assertEquals(
            setOf("complete", "start", "statistics"),
            taskApplication.customOperations.map { it.operationCode }.toSet(),
        )
        assertTrue(planApplication.dtoSchemas.isEmpty())
        assertTrue(taskApplication.dtoSchemas.isEmpty())
    }
}
