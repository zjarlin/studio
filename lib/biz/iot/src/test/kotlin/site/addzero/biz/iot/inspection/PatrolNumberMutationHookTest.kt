package site.addzero.biz.iot.inspection
import site.addzero.iot.driver.*

import site.addzero.biz.iot.inspection.plan.service.impl.applyGeneratedPlanNo
import site.addzero.biz.iot.inspection.point.service.impl.withGeneratedPointNo
import site.addzero.biz.iot.inspection.route.service.impl.withGeneratedRouteNo
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*

class PatrolNumberMutationHookTest {
    @Test
    fun `generates missing patrol numbers before create`() {
        assertEquals("202608210001", IotPatrolPoint {}.withGeneratedPointNo { "202608210001" }.pointNo)
        assertEquals("202608210002", IotPatrolRoute {}.withGeneratedRouteNo { "202608210002" }.routeNo)
        val plan = IotPatrolPlan {
            applyGeneratedPlanNo(original = null) { "202608210003" }
        }
        assertEquals("202608210003", plan.planNo)
    }

    @Test
    fun `preserves submitted patrol numbers`() {
        assertEquals("POINT-1", IotPatrolPoint { pointNo = "POINT-1" }.withGeneratedPointNo { error("unused") }.pointNo)
        assertEquals("ROUTE-1", IotPatrolRoute { routeNo = "ROUTE-1" }.withGeneratedRouteNo { error("unused") }.routeNo)
        val plan = IotPatrolPlan {
            planNo = "PLAN-1"
            applyGeneratedPlanNo(original = null) { error("unused") }
        }
        assertEquals("PLAN-1", plan.planNo)
    }

    @Test
    fun `does not generate patrol plan number before update`() {
        var generated = false
        IotPatrolPlan {
            applyGeneratedPlanNo(original = IotPatrolPlan { id = 1L }) {
                generated = true
                "unused"
            }
        }
        assertFalse(generated)
    }
}
