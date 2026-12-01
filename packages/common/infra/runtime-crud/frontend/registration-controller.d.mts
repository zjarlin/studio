export interface RegistrationProblem {
  code: string
  severity: 'error' | 'warning' | 'info'
  column?: string
  message: string
}
export interface RegistrationColumn {
  name: string
  dataType: string
  nullable: boolean
  default: string | null
  primary: boolean
  generated: boolean
  generatedAlways: boolean
}
export interface Draft {
  code: string
  definition: Record<string, unknown>
  schema: { table: string; columns: RegistrationColumn[] }
  excluded: string[]
  problems: RegistrationProblem[]
}
export interface RegistrableTable {
  table: string; code?: string; registered: boolean; registrable: boolean
  reason?: string; columnCount: number; keyColumn?: string
}
export interface RegistrationState {
  tables: RegistrableTable[]; loading: boolean; error: string
  table: string; draft: Draft | null; draftLoading: boolean; draftError: string
  code: string; registering: boolean
}
export function submitBlockerOf(problems: RegistrationProblem[] | undefined): RegistrationProblem | undefined
export function definitionOf(draft: Draft | null, code: string): Record<string, unknown>
export function codeProblemOf(code: string): string | undefined
export function initialRegistrationState(): RegistrationState
export function createRegistrationController(
  service: import('../shared/index.ts').RuntimeRegistrationService,
  state: RegistrationState,
  messages?: Record<string, string>
): {
  loadTables(): Promise<void>
  selectTable(table: string): Promise<void>
  register(): Promise<boolean>
  unregister(code?: string): Promise<boolean>
}
