export * from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs';
export interface NpmLockEntry { id: string; url: string; requestedUrl?: string; sha256: string; originalSha256: string; emission?: 'babel-compact-commonjs'; embeddedSha256?: string; embeddedStyleSha256?: string; bytes: number; transforms: Array<{ kind: string; start: number; end: number; original: string; replacement: string }> }
export interface NpmGraph { entries: Record<string, string>; modules: Array<{ id: string; code: string; links: Record<string, string> }>; lock: NpmLockEntry[] }
export interface NpmOptions { typescript?: typeof import('typescript'); previewEntry?: string; npmResolver?: (url: string) => Promise<{ code: string; url?: string }>; npmOrigin?: string }
export interface CompilerOptions extends NpmOptions {
    typescript: typeof import('typescript')
    vueRuntime: string
    previewEntry?: string
    previewInputs?: Record<string, unknown>
    npmGraph?: NpmGraph
    compactTransform?: (code: string, filename: string) => string
    jsxTransform?: (code: string, filename: string) => string
}
export interface CompiledSourcePackage { html: string; entry: string; compacted: boolean; files: string[]; dependencies: string[]; npmLock: NpmLockEntry[]; npmFactories: Record<string, string> }
export function compileSourcePackage(sourcePackage: unknown, options: CompilerOptions): CompiledSourcePackage
export function compileSourcePackageWithNpm(sourcePackage: unknown, options: CompilerOptions): Promise<CompiledSourcePackage>
export function resolveNpmDependencies(sourcePackage: unknown, options?: NpmOptions): Promise<NpmGraph>
export function createNpmResolver(options?: { fetch?: typeof fetch; origin?: string }): NonNullable<NpmOptions['npmResolver']>

export function verifyCompiledNpmIntegrity(html: string): Promise<NpmLockEntry[]>

export function sourcePackageNeedsJsx(sourcePackage: unknown): boolean

/** 属性面板可配置的组件参数：来自入口 SFC 的 defineProps / withDefaults。 */
export interface SourceComponentProp {
    name: string
    type: 'string' | 'number' | 'boolean' | 'unknown'
    required: boolean
    default?: string | number | boolean | null
}
export function sourceComponentProps(html: unknown): SourceComponentProp[]
export function propsOfSfc(source: string, file?: string): SourceComponentProp[]
