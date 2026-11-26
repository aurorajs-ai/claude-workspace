/**
 * Status of the Backlog.md dispatcher daemon of the project the monitor runs in: the launchd agent
 * `dev.aurora.backlog-dispatch.<slug>` that catalyst's `pnpm backlog:daemon install` creates.
 * The pure part classifies a snapshot; `readDaemon` gathers that snapshot from the machine.
 */
import { execFile } from 'node:child_process';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { readProcesses } from './sessions.js';

const run = promisify(execFile);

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
    return (folder
        .split('/')
        .filter(Boolean)
        // The root folder has no name of its own.
        .at(-1) ?? 'root')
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

/**
 * A line a healthy reconciler can leave last: a completed pass, or a trigger that found another pass
 * running (catalyst logs `pass N complete` before it releases the single-flight lock, so a concurrent
 * trigger can log after it) or a drain announcement.
 */
export function isHealthyLastLine(line: string): boolean {
    return /^dispatch\.ts: (pass \d+ complete — outcome=|another reconciler pass is already running|draining — )/.test(line);
}

export function classifyDaemon(s: DaemonSnapshot): DaemonState {
    if (!s.installed) return { kind: 'not-installed' };
    if (!s.loaded) return { kind: 'unloaded' };
    if (s.lastExitCode !== 0) return { kind: 'failing' };
    // A blocked or waiting outcome is a task state; only a pass that did not complete is a failure.
    if (s.lastLogLine !== undefined && !isHealthyLastLine(s.lastLogLine) && !s.reconcilerAlive) return { kind: 'failing' };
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

export interface DaemonInfo {
    project: string;
    state: DaemonState;
}

// Enough for the last line of the reconciler log.
const LOG_TAIL_BYTES = 4096;

/** Main checkout of the repository holding `cwd`, so a worktree maps to its repo; `cwd` outside git. */
export async function mainCheckout(cwd: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
        const common = stdout.trim();
        return common.endsWith('/.git') ? common.slice(0, -'/.git'.length) : cwd;
    } catch {
        return cwd;
    }
}

/** Label of the installed dispatcher agent whose working directory is `checkout`. */
async function findAgent(checkout: string): Promise<string | undefined> {
    const dir = `${homedir()}/Library/LaunchAgents`;
    const files = await readdir(dir).catch(() => [] as string[]);
    for (const file of files.filter((f) => f.startsWith(LABEL_PREFIX) && f.endsWith('.plist'))) {
        try {
            const { stdout } = await run('plutil', ['-convert', 'json', '-o', '-', `${dir}/${file}`]);
            const plist = JSON.parse(stdout) as { Label?: string; WorkingDirectory?: string };
            if (plist.WorkingDirectory === checkout && plist.Label) return plist.Label;
        } catch {
            // An unreadable plist is not this project's agent.
        }
    }
    return undefined;
}

async function lastLine(path: string): Promise<string | undefined> {
    try {
        const file = await open(path, 'r');
        try {
            const { size } = await file.stat();
            const length = Math.min(size, LOG_TAIL_BYTES);
            const buffer = Buffer.alloc(length);
            await file.read(buffer, 0, length, size - length);
            return buffer.toString('utf8').split('\n').filter((l) => l.trim()).at(-1);
        } finally {
            await file.close();
        }
    } catch {
        return undefined;
    }
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM: the process exists but belongs to another user.
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

export async function readDaemon(cwd: string): Promise<DaemonInfo> {
    const checkout = await mainCheckout(cwd);
    const label = await findAgent(checkout);
    if (!label) return { project: slugFor(checkout), state: { kind: 'not-installed' } };
    const project = label.slice(LABEL_PREFIX.length);

    const launchctl = await run('launchctl', ['print', `gui/${process.getuid!()}/${label}`]).then(
        ({ stdout }) => ({ loaded: true, ...parseLaunchctl(stdout) }),
        () => ({ loaded: false, lastExitCode: 0, runIntervalSec: undefined }),
    );
    const dispatchDir = `${checkout}/.backlog/.dispatch`;
    const logPath = `${dispatchDir}/reconciler.log`;
    const [line, logStat, slotsJson, processes] = await Promise.all([
        lastLine(logPath),
        stat(logPath).catch(() => undefined),
        readFile(`${dispatchDir}/slots.json`, 'utf8').catch(() => undefined),
        readProcesses(),
    ]);
    const slots = parseSlots(slotsJson, isAlive);
    const reconcilerAlive = [...processes.values()].some(
        (p) => p.command.includes('scripts/backlog/dispatch.ts') && p.command.includes(`${checkout}/`),
    );

    return {
        project,
        state: classifyDaemon({
            installed: true,
            ...launchctl,
            lastLogLine: line,
            logAgeSec: logStat ? (Date.now() - logStat.mtimeMs) / 1000 : undefined,
            busySlots: slots.busy,
            totalSlots: slots.total,
            reconcilerAlive,
        }),
    };
}
