import type { IndustrialScene, Pipeline, Vector } from '@scada-kernel/protocol/industrial-scene-dsl.mjs';
export interface RoutedPipeline { id: string; medium: string; diameter: number; points: Vector[] }
export function routePipeline(document: IndustrialScene, pipeline: Pipeline): Vector[]
export function routeAllPipelines(document: IndustrialScene): RoutedPipeline[]
