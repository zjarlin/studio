package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.DraftInterceptor
import org.koin.core.annotation.Single
import java.time.LocalDateTime

/** 保存记录时自动填充更新时间。 */
@Single
class BaseUpdateTimeDraftInterceptor : DraftInterceptor<BaseUpdateTime, BaseUpdateTimeDraft> {
    override fun beforeSave(draft: BaseUpdateTimeDraft, original: BaseUpdateTime?) {
        draft.updateTime = LocalDateTime.now()
    }
}
