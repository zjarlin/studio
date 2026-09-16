package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LsiLowcodeDetailTab

/** 仅输出宿主注册键，元数据不能注入任意源码路径。 */
internal fun renderCustomPanel(tab: LsiLowcodeDetailTab, modelCode: String): String = """
    |          <DetailWorkspacePanel
    |            ref="activePanel"
    |            v-if="activeTab === '${tab.tabCode.escapeTypescript().escapeHtml()}'"
    |            panel-key="${requireNotNull(tab.componentKey).escapeHtml()}"
    |            :owner="{ modelCode: '${modelCode.escapeTypescript().escapeHtml()}', id: detail.id }"
    |            :record="detail"
    |            @refresh="loadDetail(detail.id)"
    |          />
""".trimMargin()
