import type { HostDatabase } from '@zjarlin/plugin-sdk/host'

export interface PagePromptRecord {
  readonly pageKey: string
  readonly prompt: string
  readonly modelCode: string
}

/** 页面级 Pi 提示词；按租户隔离，页面路径是稳定的定位键。 */
export class PagePromptStore {
  constructor(private readonly db: HostDatabase) {}

  async init(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_agent_page_prompt (
      tenant TEXT NOT NULL,
      page_key TEXT NOT NULL,
      prompt TEXT NOT NULL,
      model_code TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant, page_key)
    )`)
  }

  async get(tenant: string, pageKey: string): Promise<PagePromptRecord> {
    const rows = await this.db.query<{ prompt: string; model_code: string }>(
      'SELECT prompt,model_code FROM studio_agent_page_prompt WHERE tenant=? AND page_key=?',
      [tenant, pageKey],
    )
    const row = rows[0]
    return row === undefined
      ? { pageKey, prompt: '', modelCode: '' }
      : { pageKey, prompt: row.prompt, modelCode: row.model_code }
  }

  /** `modelCode` 为 `undefined` 时沿用已有模型：避免只保存提示词时把已选模型清空。 */
  async save(
    tenant: string,
    pageKey: string,
    prompt: string,
    modelCode: string | undefined,
    updatedBy: string,
  ): Promise<PagePromptRecord> {
    const updatedAt = String(Date.now())
    await this.db.query(
      `INSERT INTO studio_agent_page_prompt(tenant,page_key,prompt,model_code,updated_by,updated_at)
       VALUES(?,?,?,?,?,?)
       ON CONFLICT(tenant,page_key) DO UPDATE SET
         prompt=excluded.prompt,
         model_code=CASE WHEN ? THEN studio_agent_page_prompt.model_code ELSE excluded.model_code END,
         updated_by=excluded.updated_by,
         updated_at=excluded.updated_at`,
      [tenant, pageKey, prompt, modelCode ?? '', updatedBy, updatedAt, modelCode === undefined ? 1 : 0],
    )
    const current = await this.get(tenant, pageKey)
    return { pageKey, prompt, modelCode: current.modelCode }
  }
}
