/**
 * Status of the Backlog.md dispatcher daemon of the project the monitor runs in: the launchd agent
 * `dev.aurora.backlog-dispatch.<slug>` that catalyst's `pnpm backlog:daemon install` creates.
 * The pure part classifies a snapshot; `readDaemon` gathers that snapshot from the machine.
 */

export const LABEL_PREFIX = 'dev.aurora.backlog-dispatch.';

/** Fallback launchd StartInterval of the dispatcher, in seconds. */
const DEFAULT_RUN_INTERVAL_SEC = 300;

export type DaemonState =
    | { kind: 'not-installed' }
    | { kind: 'unloaded' }
    | { kind: 'failing' }
    | { kind: 'working'; busy: number; total: number }
    | { kind: 'stale' }
    | { kind: 'idle' };

export interface DaemonSnapshot {
    installed: boolean;
    loaded: boolean;
    lastExitCode: number;
    runIntervalSec: number | undefined;
    lastLogLine: string | undefined;
    logAgeSec: number | undefined;
    busySlots: number;
    totalSlots: number;
    reconcilerAlive: boolean;
}

/** Same rule as catalyst's `agentLabelFor`: lowercase basename, anything else becomes a dash. */
export function slugFor(folder: string): string {
    return folder
        .split('/')
        .filter(Boolean)
        .at(-1)!
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-');
}

export function parseLaunchctl(output: string): { lastExitCode: number; runIntervalSec: number | undefined } {
    const exit = output.match(/last exit code = (-?\d+)/)?.[1];
    const interval = output.match(/run interval = (\d+) seconds/)?.[1];
    return { lastExitCode: exit ? Number(exit) : 0, runIntervalSec: interval ? Number(interval) : undefined };
}

export function parseSlots(json: string | undefined, isAlive: (pid: number) => boolean): { busy: number; total: number } {
    if (!json) return { busy: 0, total: 0 };
    try {
        const slots = (JSON.parse(json) as { slots?: { pid?: number | null }[] }).slots ?? [];
        const busy = slots.filter((s) => typeof s.pid === 'number' && isAlive(s.pid)).length;
        return { busy, total: slots.length };
    } catch {
        return { busy: 0, total: 0 };
    }
}

export function isPassComplete(line: string): boolean {
    return /^dispatch\.ts: pass \d+ complete — outcome=/.test(line);
}

export function classifyDaemon(s: DaemonSnapshot): DaemonState {
    if (!s.installed) return { kind: 'not-installed' };
    if (!s.loaded) return { kind: 'unloaded' };
    if (s.lastExitCode !== 0) return { kind: 'failing' };
    // A blocked or waiting outcome is a task state; only a pass that did not complete is a failure.
    if (s.lastLogLine !== undefined && !isPassComplete(s.lastLogLine) && !s.reconcilerAlive) return { kind: 'failing' };
    if (s.busySlots > 0) return { kind: 'working', busy: s.busySlots, total: s.totalSlots };
    const staleAfter = 2 * (s.runIntervalSec ?? DEFAULT_RUN_INTERVAL_SEC);
    if (s.logAgeSec !== undefined && s.logAgeSec > staleAfter && !s.reconcilerAlive) return { kind: 'stale' };
    return { kind: 'idle' };
}

export function daemonLabel(state: DaemonState): string {
    if (state.kind === 'working') return `working ${state.busy}/${state.total}`;
    if (state.kind === 'not-installed') return 'not installed';
    return state.kind;
}

const COLORS: Record<DaemonState['kind'], string> = {
    'not-installed': 'gray',
    unloaded: 'blue',
    failing: 'red',
    working: 'yellow',
    stale: '#ff8700',
    idle: 'green',
};

export function daemonColor(state: DaemonState): string {
    return COLORS[state.kind];
}
