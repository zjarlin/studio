/**
 * `/agent/*` 的持久化：直接读写 JVM 迁移留下的两张表。
 *
 * - `platform_agent_provider_settings`：服务商 Base URL + 加密后的 API Key；
 * - `platform_agent_definition`：每个 agentCode 的模型、系统提示词与输出 Schema。
 *
 * 表结构与种子由 `backend-ts/migrations/platform/{postgres,sqlite}/system/agent`
 * 维护，本包不新增迁移。PG 的 `id` 是 BIGINT、SQLite 是 INTEGER，统一按十进制
 * 字符串读写，19 位值不经过 JavaScript 的 `Number`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, type Db } from '@zjarlin/tgm-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { AgentStructuredOutput } from '../../shared/agent.ts'

type AgentDb = Pick<Db, 'connection' | 'query' | 'transaction'>
type Row = Record<string, unknown>

/** 与 JVM `PROVIDER_CODE` 一致；表中只允许这一行。 */
const PROVIDER_CODE = 'openai'

export interface AgentProviderSettingsRow {
  readonly id: string
  readonly baseUrl: string
  readonly encryptedApiKey: string
}

export interface AgentPagePromptRow {
  readonly pageKey: string
  readonly prompt: string
  readonly modelCode: string
}

export interface AgentDefinitionRow {
  readonly id: string
  readonly agentCode: string
  readonly name: string
  readonly modelCode: string
  readonly instructions: string
  readonly structuredOutput: AgentStructuredOutput
  readonly status: number
}

/** 一次查询的绑定参数与占位符生成器；参数顺序与 SQL 文本顺序严格一致。 */
interface Bindings {
  readonly values: unknown[]
  readonly add: (value: unknown) => string
}

@Single()
export class AgentStore {
  constructor(@inject(GRM_DB) private readonly db: AgentDb) {}

  /** 当前服务商设置；没有行时返回 `null`（设置页仍要显示默认 Base URL）。 */
  async settings(): Promise<AgentProviderSettingsRow | null> {
    return this.findSettings(this.db.query.bind(this.db))
  }

  /** 保存设置；有行就更新，没有行才分配雪花号插入。 */
  async saveSettings(baseUrl: string, encryptedApiKey: string, userId: number): Promise<AgentProviderSettingsRow> {
    return this.db.transaction(async (session) => {
      const b = this.bindings()
      const existing = await session.query<Row>(
        `SELECT id FROM platform_agent_provider_settings `
        + `WHERE lower(provider_code) = lower(${b.add(PROVIDER_CODE)}) LIMIT 1`,
        b.values,
      )
      const id = existing.rows[0]?.id
      if (id !== undefined && id !== null) {
        const u = this.bindings()
        await session.query(
          `UPDATE platform_agent_provider_settings SET base_url = ${u.add(baseUrl)}, `
          + `encrypted_api_key = ${u.add(encryptedApiKey)}, update_time = CURRENT_TIMESTAMP, `
          + `updater = ${u.add(userId)} WHERE ${this.idEquals('id', String(id), u)}`,
          u.values,
        )
      } else {
        const i = this.bindings()
        await session.query(
          `INSERT INTO platform_agent_provider_settings(`
          + `id, provider_code, base_url, encrypted_api_key, create_time, update_time, creator, updater`
          + `) VALUES (${i.add(legacyIdGenerator.next())}, ${i.add(PROVIDER_CODE)}, `
          + `${i.add(baseUrl)}, ${i.add(encryptedApiKey)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, `
          + `${i.add(userId)}, ${i.add(userId)})`,
          i.values,
        )
      }
      const saved = await this.findSettings(session.query.bind(session))
      if (saved === null) throw new Error('保存 Agent 设置后没有读回行')
      return saved
    })
  }

  /** 按 agentCode 读定义；不筛状态，与 JVM 设置页的 `requireDefinition` 一致。 */
  async definition(agentCode: string): Promise<AgentDefinitionRow | null> {
    return this.findDefinition(this.db.query.bind(this.db), agentCode, false)
  }

  /** 结构化输出只使用已启用定义；与 JVM `findEnabled` 一致。 */
  async enabledDefinition(agentCode: string): Promise<AgentDefinitionRow | null> {
    return this.findDefinition(this.db.query.bind(this.db), agentCode, true)
  }

  /** 页面级助手提示词：复用 `platform_agent_definition`，agentCode 固定为 `page:<pageKey>`。 */
  async pagePrompt(pageKey: string): Promise<AgentPagePromptRow | null> {
    const row = await this.findDefinition(this.db.query.bind(this.db), pagePromptCode(pageKey), false)
    if (row === null) return null
    return { pageKey, prompt: row.instructions, modelCode: row.modelCode }
  }

  /** 保存页面级提示词；不存在时创建定义行，其他字段保持可编辑默认值。 */
  async savePagePrompt(
    pageKey: string,
    prompt: string,
    modelCode: string | undefined,
    userId: number,
  ): Promise<AgentPagePromptRow> {
    return this.db.transaction(async (session) => {
      const code = pagePromptCode(pageKey)
      const current = await this.findDefinition(session.query.bind(session), code, false)
      if (current === null) {
        const b = this.bindings()
        await session.query(
          `INSERT INTO platform_agent_definition(`
          + `id, agent_code, name, model_code, instructions, tool_codes, structured_output, `
          + `status, version, create_time, update_time, creator, updater`
          + `) VALUES (${b.add(legacyIdGenerator.next())}, ${b.add(code)}, ${b.add(`页面助手 · ${pageKey}`)}, `
          + `${b.add(modelCode ?? '')}, ${b.add(prompt)}, ${this.jsonParam(b.add('[]'))}, `
          + `${this.jsonParam(b.add(JSON.stringify(PAGE_PROMPT_OUTPUT)))}, 1, 1, CURRENT_TIMESTAMP, `
          + `CURRENT_TIMESTAMP, ${b.add(userId)}, ${b.add(userId)})`,
          b.values,
        )
      } else {
        const b = this.bindings()
        await session.query(
          `UPDATE platform_agent_definition SET instructions = ${b.add(prompt)}, `
          + `model_code = ${b.add(modelCode ?? current.modelCode)}, update_time = CURRENT_TIMESTAMP, `
          + `updater = ${b.add(userId)} WHERE ${this.idEquals('id', current.id, b)}`,
          b.values,
        )
      }
      const saved = await this.findDefinition(session.query.bind(session), code, false)
      if (saved === null) throw new Error('保存页面提示词后没有读回行')
      return { pageKey, prompt: saved.instructions, modelCode: saved.modelCode }
    })
  }

  /** 更新定义；agentCode / name / 状态不动，只改可编辑的三列。 */
  async updateDefinition(
    agentCode: string,
    modelCode: string,
    instructions: string,
    structuredOutput: AgentStructuredOutput,
    userId: number,
  ): Promise<AgentDefinitionRow> {
    return this.db.transaction(async (session) => {
      const current = await this.findDefinition(session.query.bind(session), agentCode, false)
      if (current === null) throw platformError('notFound', `结构化输出配置不存在：${agentCode}`)
      const b = this.bindings()
      await session.query(
        `UPDATE platform_agent_definition SET model_code = ${b.add(modelCode)}, `
        + `instructions = ${b.add(instructions)}, structured_output = ${this.jsonParam(b.add(JSON.stringify(structuredOutput)))}, `
        + `update_time = CURRENT_TIMESTAMP, updater = ${b.add(userId)} `
        + `WHERE ${this.idEquals('id', current.id, b)}`,
        b.values,
      )
      const saved = await this.findDefinition(session.query.bind(session), agentCode, false)
      if (saved === null) throw new Error('更新 Agent 定义后没有读回行')
      return saved
    })
  }

  private async findSettings(
    query: (text: string, params?: readonly unknown[]) => Promise<{ readonly rows: Row[] }>,
  ): Promise<AgentProviderSettingsRow | null> {
    const b = this.bindings()
    const result = await query(
      `SELECT id, base_url, encrypted_api_key FROM platform_agent_provider_settings `
      + `WHERE lower(provider_code) = lower(${b.add(PROVIDER_CODE)}) LIMIT 1`,
      b.values,
    )
    const row = result.rows[0]
    return row === undefined ? null : {
      id: String(row.id ?? ''),
      baseUrl: text(row.base_url),
      encryptedApiKey: text(row.encrypted_api_key),
    }
  }

  private async findDefinition(
    query: (text: string, params?: readonly unknown[]) => Promise<{ readonly rows: Row[] }>,
    agentCode: string,
    enabledOnly: boolean,
  ): Promise<AgentDefinitionRow | null> {
    const b = this.bindings()
    const result = await query(
      `SELECT id, agent_code, name, model_code, instructions, structured_output, status `
      + `FROM platform_agent_definition WHERE agent_code = ${b.add(agentCode)}`
      + `${enabledOnly ? ' AND status = 1' : ''} LIMIT 1`,
      b.values,
    )
    const row = result.rows[0]
    return row === undefined ? null : definitionOf(row)
  }

  private bindings(): Bindings {
    const style = this.db.connection().placeholder
    const values: unknown[] = []
    return {
      values,
      add: (value: unknown): string => {
        values.push(value)
        return placeholderOf(style, values.length)
      },
    }
  }

  private idEquals(column: string, value: string, b: Bindings): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    return `${column} = ${b.add(value)}`
  }

  private jsonParam(placeholder: string): string {
    return this.db.connection().dialect === 'postgres' ? `${placeholder}::jsonb` : placeholder
  }
}

const PAGE_PROMPT_OUTPUT: AgentStructuredOutput = {
  name: 'page_prompt',
  description: null,
  schema: {},
  strict: false,
}

function pagePromptCode(pageKey: string): string {
  return `page:${pageKey}`
}

function definitionOf(row: Row): AgentDefinitionRow {
  return {
    id: String(row.id ?? ''),
    agentCode: text(row.agent_code),
    name: text(row.name),
    modelCode: text(row.model_code),
    instructions: text(row.instructions),
    structuredOutput: parseStructuredOutput(row.structured_output),
    status: Number(row.status ?? 0),
  }
}

function parseStructuredOutput(value: unknown): AgentStructuredOutput {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('platform_agent_definition.structured_output 不是对象')
  }
  const output = parsed as Partial<AgentStructuredOutput>
  return {
    name: text(output.name),
    description: output.description === undefined || output.description === null ? null : text(output.description),
    schema: typeof output.schema === 'object' && output.schema !== null && !Array.isArray(output.schema)
      ? output.schema as Record<string, unknown>
      : {},
    strict: output.strict === true,
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}
