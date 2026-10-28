import type * as THREE from 'three'
import type { IndustrialScene, Pipeline, Vector } from './dsl.mjs'
export interface CompileOptions { ground?: boolean; grid?: boolean; labels?: boolean; supports?: boolean }
export function buildIndustrialScene(engine: typeof THREE, input: IndustrialScene, options?: CompileOptions): THREE.Group
export function disposeIndustrialScene(root: THREE.Object3D): void
export function buildPipeline(engine: typeof THREE, pipeline: Pipeline & { points: Vector[] }, color?: string, supports?: boolean): THREE.Group
