package site.addzero.platform.persistence.model

import org.babyfish.jimmer.meta.TypedProp
import org.babyfish.jimmer.sql.DraftInterceptor
import org.koin.core.annotation.Single
import java.time.LocalDateTime

/** 新增记录时自动填充创建时间。 */
@Single
class BaseCreateTimeDraftInterceptor : DraftInterceptor<BaseCreateTime, BaseCreateTimeDraft> {
    override fun dependencies(): Collection<TypedProp<BaseCreateTime, *>> =
        listOf(BaseCreateTimeProps.CREATE_TIME)

    override fun beforeSave(draft: BaseCreateTimeDraft, original: BaseCreateTime?) {
        draft.createTime = original?.createTime ?: LocalDateTime.now()
    }
}
