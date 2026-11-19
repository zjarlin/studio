import request from '@ui-kit/http'
import type { EntityId } from '@ui-kit/types'

/** 告警配置可关联的规则引擎规则；数据源与「规则引擎」页面一致。 */
export interface RuleOption {
  id: EntityId
  name: string
  ruleCode?: string
  status?: string
}

/** 后端 /page 限制 pageSize 为 1..100。 */
const MAX_PAGE_SIZE = 100

const normalizeRule = (rule: RuleOption): RuleOption => ({
  id: String(rule.id),
  name: rule.name,
  ruleCode: rule.ruleCode,
  status: rule.status
})

/** 名称后带编码，避免同名规则无法区分。 */
export const formatRuleLabel = (rule: RuleOption): string =>
  rule.ruleCode ? `${rule.name}（${rule.ruleCode}）` : rule.name

export const RuleOptionApi = {
  async list(keyword?: string): Promise<RuleOption[]> {
    const page = await request.get<{ list?: RuleOption[] }>({
      url: '/iot/general-rule-engine/page',
      params: {
        pageNo: 1,
        pageSize: MAX_PAGE_SIZE,
        keyword: keyword?.trim() || undefined
      }
    })
    return (page.list ?? []).filter((rule) => Boolean(rule.id)).map(normalizeRule)
  },

  /**
   * 按编号直接解析规则名称。
   * 列表分页只取第一页，告警配置里保存的历史编号可能不在其中；
   * 这里按编号逐条查询，保证 tag 能回显名称而不是裸编号。
   */
  async resolve(ids: EntityId[]): Promise<Record<string, RuleOption>> {
    const uniqueIds = [...new Set(ids.map(String))].filter(Boolean)
    const entries = await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          const rule = await request.get<RuleOption>({
            url: '/iot/general-rule-engine/get',
            params: { id }
          })
          return rule?.id ? ([id, normalizeRule(rule)] as const) : null
        } catch {
          return null
        }
      })
    )
    return Object.fromEntries(
      entries.filter((entry): entry is readonly [string, RuleOption] => Boolean(entry))
    )
  }
}
