package site.addzero.biz.site.recruitment.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.koin.core.annotation.Single
import site.addzero.biz.site.recruitment.generated.dto.JobDetailOutput
import site.addzero.biz.site.recruitment.generated.dto.JobListOutput
import site.addzero.biz.site.recruitment.generated.entity.*
import site.addzero.biz.site.recruitment.generated.service.RecruitmentService
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException

/**
 * 招聘功能中无法从元数据安全推导的公开查询。
 */
@Single
class RecruitmentServiceImpl(
    private val sqlClient: KSqlClient,
) : RecruitmentService {
    /** 分页查询可公开展示的招聘职位。 */
    override suspend fun jobs(publicOnly: Boolean, page: Int, pageSize: Int): PageResult<JobListOutput> =
        withContext(Dispatchers.IO) {
            val result = sqlClient.createQuery(SiteJob::class) {
                where(table.deletedTime.isNull())
                if (publicOnly) {
                    where(table.enabled eq true)
                }
                orderBy(table.sortOrder.asc(), table.id.desc())
                select(table)
            }.fetchPage(page.coerceAtLeast(1) - 1, pageSize.coerceIn(1, MAX_PAGE_SIZE))
            PageResult(list = result.rows.map(SiteJob::toListView), total = result.totalRowCount)
        }

    /** 按主键查询可公开展示的招聘职位。 */
    override suspend fun get(id: Long, publicOnly: Boolean): JobDetailOutput = withContext(Dispatchers.IO) {
        findJob(id, publicOnly)?.toDetailView() ?: throw ValidationException("招聘职位不存在")
    }

    private fun findJob(id: Long, publicOnly: Boolean): SiteJob? = sqlClient.createQuery(SiteJob::class) {
        where(table.id eq id)
        where(table.deletedTime.isNull())
        if (publicOnly) {
            where(table.enabled eq true)
        }
        select(table)
    }.execute().firstOrNull()
}

private fun SiteJob.toListView() = JobListOutput(
    id, title, department, location, education, employmentType, summary,
    responsibilities, requirements, preferred, sortOrder, enabled,
)

private fun SiteJob.toDetailView() = JobDetailOutput(
    id, title, department, location, education, employmentType, summary,
    responsibilities, requirements, preferred, detailHtml, sortOrder, enabled,
    createTime.toString(), updateTime.toString(),
)

private const val MAX_PAGE_SIZE = 100
