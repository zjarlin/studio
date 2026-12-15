import type { IndustrialScene, Pipeline, Vector } from '@scada-kernel/protocol/industrial-scene-dsl.mjs';
import type * as THREE from 'three';
export interface CompileOptions { ground?: boolean; grid?: boolean; labels?: boolean; supports?: boolean; models?: Map<string, THREE.Group> }
export function buildIndustrialScene(engine: typeof THREE, input: IndustrialScene, options?: CompileOptions): THREE.Group
export function disposeIndustrialScene(root: THREE.Object3D): void
export function buildPipeline(engine: typeof THREE, pipeline: Pipeline & { points: Vector[] }, color?: string, supports?: boolean): THREE.Group
