package site.addzero.biz.site

import site.addzero.biz.site.news.generated.service.NewsServiceImpl

import site.addzero.biz.site.information.generated.service.InformationServiceImpl

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.site.information.generated.service.InformationQueryService
import site.addzero.biz.site.news.generated.service.AdminNewsService
import site.addzero.biz.site.news.generated.service.PublicNewsService
import site.addzero.biz.site.recruitment.generated.service.SiteJobService
import site.addzero.biz.site.recruitment.generated.service.SiteJobServiceImpl
import site.addzero.platform.lowcode.IService
import site.addzero.platform.lowcode.ServiceImpl
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport

class LowcodeCorporateSiteGenerationTest {
    @Test
    fun `only declared business contracts require a feature service implementation`() {
        val featureServices = mapOf(
            InformationQueryService::class.java to InformationServiceImpl::class.java,
            AdminNewsService::class.java to NewsServiceImpl::class.java,
            PublicNewsService::class.java to NewsServiceImpl::class.java,
        )

        featureServices.forEach { (service, implementation) ->
            assertTrue(service.isAssignableFrom(implementation), "${implementation.name} 必须实现 ${service.name}")
            assertTrue(
                implementation.interfaces.contains(service),
                "${implementation.name} 必须直接声明 ${service.name}，供 Koin 编译期识别",
            )
        }
    }

    @Test
    fun `generated entity services follow the IService and ServiceImpl contract`() {
        assertTrue(IService::class.java.isAssignableFrom(SiteJobService::class.java))
        assertTrue(ServiceImpl::class.java.isAssignableFrom(SiteJobServiceImpl::class.java))
        val serviceMethods = setOf(
            "create",
            "upsert",
            "update",
            "delete",
            "deleteList",
            "findById",
            "simpleList",
            "page",
        )
        assertTrue(
            SiteJobService::class.java.methods.map { method -> method.name }.containsAll(serviceMethods),
        )
    }

    @Test
    fun `information public transport and internal query service stay aligned`() {
        val publicContract = runtimeApiContract("publicIndustryInformation")
        val queryContract = runtimeApiContract("informationQueries")

        assertEquals(
            publicContract.customOperations.map { operation -> operation.operationCode }.toSet(),
            queryContract.customOperations.map { operation -> operation.operationCode }.toSet(),
        )
        assertTrue(publicContract.customOperations.all { operation ->
            operation.implementation == LowcodeOperationImplementation.EXISTING_REST &&
                operation.transport == LowcodeOperationTransport.HTTP &&
                !operation.authenticated
        })
        assertTrue(queryContract.customOperations.all { operation ->
            operation.implementation == LowcodeOperationImplementation.SERVICE_ONLY &&
                operation.transport == LowcodeOperationTransport.INTERNAL &&
                operation.authenticated &&
                !operation.responseEnvelope
        })
    }

    @Test
    fun `generates the intended corporate site contracts without duplicate operations`() {
        val contracts = listOf(
            runtimeModelContract("siteBanner"),
            runtimeModelContract("sitePartner"),
            runtimeModelContract("companyHistory"),
            runtimeModelContract("companyCertificate"),
            runtimeModelContract("companyProfile"),
            runtimeModelContract("siteProduct"),
            runtimeModelContract("siteSolution"),
            runtimeModelContract("siteJob"),
            runtimeModelContract("contactLead"),
            runtimeModelContract("demoBooking"),
            runtimeModelContract("siteConfig"),
            runtimeModelContract("siteNews"),
            runtimeModelContract("siteIndustryInformation"),
            runtimeApiContract("adminNews"),
            runtimeApiContract("publicNews"),
            runtimeApiContract("publicIndustryInformation"),
        )
        val entityContracts = contracts.filter { contract -> contract.enabledOperations.isNotEmpty() }
        val contractsByPath = entityContracts.associateBy { contract -> contract.path }

        assertEquals(
            setOf(
                "/site/banner",
                "/site/partner",
                "/site/company-history",
                "/site/company-certificate",
                "/site/company-profile",
                "/site/product",
                "/site/solution",
                "/site/job",
                "/site/contact-lead",
                "/site/demo-booking",
                "/site/config",
                "/site/news",
                "/site/information",
            ),
            contractsByPath.keys,
        )
        assertEquals(entityContracts.size, contractsByPath.size)

        val customOperations = contracts.flatMap { contract -> contract.customOperations }
        assertEquals(
            setOf(
                "/api/public/news",
                "/api/public/news/{id}",
                "/api/public/information",
                "/api/public/information/featured",
                "/api/public/information/latest",
                "/api/public/information/{id}",
            ),
            customOperations.map { operation -> operation.path }.toSet(),
        )
        assertEquals(9, customOperations.size)
        assertTrue(customOperations.none { operation -> "/admin" in operation.path })
        assertTrue(customOperations.none { operation -> operation.path == "/api/public/login" })

        val routeOperations = contracts.flatMap { contract ->
            contract.enabledOperations.map { operation -> "${contract.path}:$operation" }
        }
        assertEquals(routeOperations.size, routeOperations.distinct().size)

        assertEquals("\u5b98\u7f51\u4ea7\u54c1\u3002", contractsByPath.getValue("/site/product").modelDescription)
        val productCreateTime = contractsByPath.getValue("/site/product").properties.single { property ->
            property.name == "createTime"
        }
        assertTrue(productCreateTime.required)
        assertFalse(productCreateTime.createWritable)
        assertFalse(productCreateTime.updateWritable)
        val standardCrud = setOf("CREATE", "UPDATE", "DELETE", "DELETE_LIST", "GET", "PAGE")
        assertTrue(entityContracts.all { contract -> contract.enabledOperations.toSet() == standardCrud })
        assertFalse("SIMPLE_LIST" in contractsByPath.getValue("/site/product").enabledOperations)
        assertEquals(
            setOf("imageFile.id", "imageFile.url", "imageFile.name", "imageFile.type"),
            contractsByPath.getValue("/site/banner").fetchPaths.toSet(),
        )
        assertEquals(
            setOf("logoFile.id", "logoFile.url", "logoFile.name", "logoFile.type"),
            contractsByPath.getValue("/site/partner").fetchPaths.toSet(),
        )
        assertEquals(
            setOf("imageFile.id", "imageFile.url", "imageFile.name", "imageFile.type"),
            contractsByPath.getValue("/site/company-certificate").fetchPaths.toSet(),
        )
        listOf("/site/product", "/site/solution", "/site/information").forEach { path ->
            assertEquals(
                setOf("coverFile.id", "coverFile.url", "coverFile.name", "coverFile.type"),
                contractsByPath.getValue(path).fetchPaths.toSet(),
            )
        }
        mapOf(
            "/site/banner" to "imageFileId",
            "/site/partner" to "logoFileId",
            "/site/company-certificate" to "imageFileId",
            "/site/product" to "coverFileId",
            "/site/solution" to "coverFileId",
            "/site/information" to "coverFileId",
        ).forEach { (path, propertyName) ->
            val property = contractsByPath.getValue(path).properties.single { candidate ->
                candidate.name == propertyName
            }
            assertEquals("integer", property.type)
            assertEquals("int64", property.format)
        }
        assertTrue(
            setOf("summary", "responsibilities", "requirements", "preferred").all { propertyName ->
                contractsByPath.getValue("/site/job").properties.any { property ->
                    property.name == propertyName && property.type == "string"
                }
            },
        )
        assertEquals(
            setOf("name", "category", "enabled"),
            contractsByPath.getValue("/site/product").queryFields.map { field -> field.parameterName }.toSet(),
        )
        assertEquals(
            setOf("title", "category", "status", "featured", "enabled"),
            contractsByPath.getValue("/site/information").queryFields.map { field -> field.parameterName }.toSet(),
        )
        assertEquals(
            listOf("sortOrder:ASC", "id:DESC"),
            contractsByPath.getValue("/site/company-history").defaultOrders.map { order ->
                "${order.propertyName}:${order.direction.name}"
            },
        )
    }
}
