package site.addzero.biz.iot.project

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.DraftInterceptor
import org.koin.core.annotation.Single
import site.addzero.biz.iot.project.generated.entity.IotProject
import site.addzero.biz.iot.project.generated.entity.IotProjectDraft

/** 首次保存项目时补齐图类型，保持各数据库的资产语义一致。 */
@Single
class ProjectNodeDraftInterceptor : DraftInterceptor<IotProject, IotProjectDraft> {
    override fun beforeSave(draft: IotProjectDraft, original: IotProject?) {
        if (original == null && !ImmutableObjects.isLoaded(draft, "nodeType")) {
            draft.nodeType = "PROJECT"
        }
    }
}
