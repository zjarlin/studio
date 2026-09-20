package site.addzero.biz.site.common

import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.biz.site.about.generated.entity.CompanyCertificate
import site.addzero.biz.site.about.generated.entity.CompanyHistory
import site.addzero.biz.site.home.generated.entity.SiteBanner
import site.addzero.biz.site.home.generated.entity.SitePartner
import site.addzero.biz.site.content.generated.entity.SiteProduct
import site.addzero.biz.site.information.generated.entity.SiteIndustryInformation
import site.addzero.biz.site.lead.generated.entity.ContactLead
import site.addzero.biz.site.lead.generated.entity.DemoBooking
import site.addzero.platform.core.ValidationException

class SiteGeneratedCrudValidationTest {
    @Test
    fun `generated CRUD hooks reject values beyond database column limits`() {
        assertThrows(ValidationException::class.java) {
            SiteBannerMutationHook().beforeCreate(SiteBanner { title = "x".repeat(129) })
        }
        assertThrows(ValidationException::class.java) {
            SitePartnerMutationHook().beforeCreate(SitePartner { name = "x".repeat(129) })
        }
        assertThrows(ValidationException::class.java) {
            CompanyHistoryMutationHook().beforeCreate(CompanyHistory { yearLabel = "x".repeat(33) })
        }
        assertThrows(ValidationException::class.java) {
            CompanyCertificateMutationHook().beforeCreate(
                CompanyCertificate { description = "x".repeat(513) },
            )
        }
        assertThrows(ValidationException::class.java) {
            SiteIndustryInformationMutationHook().beforeCreate(
                SiteIndustryInformation { sourceName = "x".repeat(129) },
            )
        }
    }

    @Test
    fun `generated CRUD hooks ignore unloaded optional properties`() {
        assertDoesNotThrow {
            SiteBannerMutationHook().beforeUpdate(SiteBanner { title = "首页" })
        }
    }

    @Test
    fun `contact company is optional while demo booking company remains required`() {
        assertDoesNotThrow {
            ContactLeadMutationHook().beforeCreate(
                ContactLead {
                    name = "访客"
                    company = null
                    phone = "13800138000"
                    source = "官网"
                    status = "NEW"
                },
            )
        }
        assertThrows(ValidationException::class.java) {
            DemoBookingMutationHook().beforeCreate(
                DemoBooking {
                    name = "访客"
                    company = ""
                    phone = "13800138000"
                    source = "官网"
                    status = "NEW"
                },
            )
        }
    }

    @Test
    fun `generated CRUD hooks normalize text and sanitize rich content`() {
        val prepared = SiteProductMutationHook().prepareCreate(
            SiteProduct {
                name = "  产品  "
                category = "  "
                detailHtml = "<p>正文</p><script>alert(1)</script>"
            },
        )

        assertEquals("产品", prepared.name)
        assertEquals(null, prepared.category)
        assertEquals("<p>正文</p>", prepared.detailHtml)
    }

    @Test
    fun `information CRUD hook normalizes status and sanitizes content`() {
        val prepared = SiteIndustryInformationMutationHook().prepareCreate(
            SiteIndustryInformation {
                title = "  行业动态  "
                status = " draft "
                contentHtml = "<p>正文</p><script>alert(1)</script>"
            },
        )

        assertEquals("行业动态", prepared.title)
        assertEquals("DRAFT", prepared.status)
        assertEquals("<p>正文</p>", prepared.contentHtml)
    }
}
