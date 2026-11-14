export * from '../../../../../common/canvas-kernel/src/template/source-package.mjs'
export { compileSourcePackage, sourcePackageNeedsJsx } from './compiler.mjs'

export { createNpmResolver, resolveNpmDependencies, compileSourcePackageWithNpm } from './npm.mjs'
export { verifyCompiledNpmIntegrity } from './npm-integrity.mjs'
export { sourceComponentProps, propsOfSfc } from './props-contract.mjs'
