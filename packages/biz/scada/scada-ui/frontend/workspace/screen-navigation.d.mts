import type { ScadaView } from '@scada-host/workspace/desktop';

export function openDrawingScreen(
    views: ScadaView[],
    screenKey: string,
    changeEditor: (viewId: string, mode: 'run') => Promise<void>,
    missing: (screenKey: string) => void
): Promise<boolean>
