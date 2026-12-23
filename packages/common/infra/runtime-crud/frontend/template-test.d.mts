export interface TestSendDeclaration {
  channel: 1 | 2 | 3
  recipientLabel: string
  recipientPlaceholder: string
}

export function testSendOf(metadata: unknown): TestSendDeclaration | null
export function templateParamsOf(row: unknown): string[]
export function isAlarmTemplateParams(params: unknown): boolean
export function exampleValuesOf(params: unknown): Record<string, string>
