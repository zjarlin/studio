// IPv6 支持（白皮书 §5.4.4）的公开契约。

export const ADDRESS_FAMILIES: { IPV4: string; IPV6: string; IPV4_MAPPED: string }
export const ADDRESS_SCOPES: { LOOPBACK: string; LINK_LOCAL: string; UNIQUE_LOCAL: string; MULTICAST: string; GLOBAL: string }

export function parseIpv4(text: string): number[] | null
export function parseIpv6(text: string): { groups: number[]; mapped: number[] | null } | null
export function familyOf(text: string): string
export function normalizeAddress(text: string): string
export function scopeOf(text: string): string
export function equals(left: string, right: string): boolean
export function isLoopback(text: string): boolean
export function formatHostPort(host: string, port: number): string
export function parseHostPort(text: string): { host: string; port: number }
export function dualStackPlan(options?: { port?: number; v6Only?: boolean }): {
  listeners: { host: string; port: number; family: string; accepts: string[] }[]
}
