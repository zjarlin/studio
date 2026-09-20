package site.addzero.biz.site.home

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.site.home.generated.entity.SiteBanner
import site.addzero.biz.site.home.generated.entity.SitePartner
import site.addzero.biz.site.home.generated.service.toView
import site.addzero.platform.web.PublicApiUrlResolver
import java.time.LocalDateTime

class HomePublicUrlMappingTest {
    @Test
    fun `缺少文件关联时公开首页保持空图片地址`() {
        val resolver = PublicApiUrlResolver {
            error("缺少文件关联时不应解析公开地址")
        }
        val now = LocalDateTime.of(2026, 8, 25, 0, 0)
        val banner = SiteBanner {
            id = 1
            title = "示例轮播"
            subtitle = null
            linkUrl = null
            sortOrder = 0
            enabled = true
            imageFile = null
            createTime = now
            updateTime = null
        }
        val partner = SitePartner {
            id = 2
            name = "示例伙伴"
            linkUrl = null
            sortOrder = 0
            enabled = true
            logoFile = null
            createTime = now
            updateTime = null
        }

        assertEquals("", banner.toView(resolver).imageUrl)
        assertEquals("", partner.toView(resolver).logoUrl)
    }
}
