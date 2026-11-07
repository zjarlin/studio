// 安全管理体系（白皮书 §5.3）的公开契约。

export const SECURITY_SCOPES: Record<string, string>
export const SECURITY_ACTIONS: string[]
export const ACCOUNT_TYPES: Record<string, string>

export interface AccessRule {
  role: string
  scope: string | null
  action: string | null
  target: string | null
}

export interface SecurityUser {
  name: string
  roles?: string[]
  accounts?: string[]
}

export interface AccessRequest {
  scope: string
  action: string
  target?: string | null
}

export function defineRule(input: Partial<AccessRule> & { role: string }): AccessRule
export function validateRules(rules: (Partial<AccessRule> & { role: string })[]): AccessRule[]
export function authorize(rules: (Partial<AccessRule> & { role: string })[], user: SecurityUser, request: AccessRequest): { allowed: boolean; reason: string; matchedRule: AccessRule | null }

export interface SignatureRequest {
  scope: string
  action: string
  target: string
  reason: string
}

export interface SignatureChallenge {
  scope: string
  action: string
  target: string
  reason: string
  digest: string
}

export interface ElectronicSignature {
  user: string
  digest: string
  scope: string
  action: string
  target: string
  reason: string
  signedAt: number
  expiresAt: number | null
}

export function signatureChallenge(request: SignatureRequest): SignatureChallenge
export function sign(challenge: SignatureRequest, signature: { user: string; challenge: SignatureChallenge; signedAt?: number; expiresAt?: number | null }, options?: { roles?: string[]; rules?: (Partial<AccessRule> & { role: string })[]; now?: number }): { ok: boolean; reason: string; signature: ElectronicSignature | null }
export function verifySignature(signature: ElectronicSignature | null, request: SignatureRequest, options?: { now?: number }): { valid: boolean; reason: string }

export interface AuditEntry {
  at: string
  user: string
  action: string
  scope?: string | null
  target?: string | null
  detail?: unknown
}

export interface AuditRecord extends AuditEntry {
  seq: number
  previous: string
  hash: string
}

export function createAuditChain(genesis?: string): { append(entry: AuditEntry): AuditRecord; records(): AuditRecord[] }
export function verifyAuditChain(records: AuditRecord[]): { valid: boolean; brokenAt: number | null }
