export interface QueryCategory {
  value: string
  table: string
  label: string
  timeColumn: string | null
}

export interface QueryGuideOptions {
  category?: string
  deviceId?: string
  propertyId?: string
  level?: string
  metric?: string
  from?: string
  to?: string
  bucketSeconds?: number
  limit?: number
  /** 事件游标：只取 id 大于该值的事件记录。 */
  after?: string
}

export interface QueryRequest {
  method: string
  path: string
  query: Record<string, string>
}

export const QUERY_CATEGORIES: QueryCategory[]
export function categoryOf(value?: string): QueryCategory
export function safeIdentifier(value: unknown): string
export function numericId(value: unknown): string
export function buildQuerySql(options?: QueryGuideOptions): string
export function buildQueryRequest(options?: QueryGuideOptions): QueryRequest
export function validateRange(from: string, to: string): string | null
