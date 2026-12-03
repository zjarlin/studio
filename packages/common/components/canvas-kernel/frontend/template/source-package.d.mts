export interface SourcePackageFile { path: string; content: string }
export interface SymbolSourcePackage {
  version: 1
  entry: string
  files: SourcePackageFile[]
  dependencies: Array<'vue' | 'echarts'>
  npmDependencies?: Record<string, string>
}
export interface SourcePackageDiagnostic {
  code: string
  file: string
  message: string
  line?: number
  column?: number
}
export class SourcePackageError extends Error {
  diagnostic: SourcePackageDiagnostic
  constructor(code: string, file: string, message: string, line?: number, column?: number)
}
export const SOURCE_PACKAGE_LIMITS: Readonly<{ files: number; fileBytes: number; totalBytes: number }>
export function isSourceNpmDependencyName(name: string): boolean
export function validateSourcePackage(value: unknown): SymbolSourcePackage
export function resolvePackageImport(sourcePackage: SymbolSourcePackage, importer: string, specifier: string): { kind: 'runtime' | 'file' | 'npm'; id: string }
