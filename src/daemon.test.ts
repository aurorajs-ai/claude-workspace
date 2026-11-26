import { describe, expect, it } from 'vitest';
import {
    classifyDaemon,
    daemonColor,
    daemonLabel,
    parseLaunchctl,
    parseSlots,
    slugFor,
    type DaemonSnapshot,
} from './daemon.js';

const snap = (over: Partial<DaemonSnapshot>): DaemonSnapshot => ({
    installed: true,
    loaded: true,
    lastExitCode: 0,
    runIntervalSec: 300,
    lastLogLine: 'dispatch.ts: pass 1 complete — outcome=no-queued-task',
    logAgeSec: 60,
    busySlots: 0,
    totalSlots: 3,
    reconcilerAlive: false,
    ...over,
});

describe('slugFor', () => {
    it('lowercases the folder name and replaces other characters with dashes', () => {
        expect(slugFor('/x/Aurora Catalyst')).toBe('aurora-catalyst');
        expect(slugFor('/x/catalyst')).toBe('catalyst');
    });

    it('names the root folder instead of throwing', () => {
        expect(slugFor('/')).toBe('root');
    });
});

describe('parseLaunchctl', () => {
    it('reads the last exit code and the run interval', () => {
        const out = 'gui/501/x = {\n\tstate = not running\n\tlast exit code = 78\n\trun interval = 300 seconds\n}';
        expect(parseLaunchctl(out)).toEqual({ lastExitCode: 78, runIntervalSec: 300 });
    });

    it('treats a job that never exited as exit code 0', () => {
        expect(parseLaunchctl('\tlast exit code = (never exited)\n')).toEqual({ lastExitCode: 0, runIntervalSec: undefined });
    });
});

describe('parseSlots', () => {
    const alive = (pid: number) => pid === 10;

    it('counts the slots whose worker is alive', () => {
        const json = JSON.stringify({ slots: [{ pid: 10 }, { pid: null }] });
        expect(parseSlots(json, alive)).toEqual({ busy: 1, total: 2 });
    });

    it('ignores a dead worker pid', () => {
        expect(parseSlots(JSON.stringify({ slots: [{ pid: 11 }] }), alive)).toEqual({ busy: 0, total: 1 });
    });

    it('returns no slots for a missing or malformed file', () => {
        expect(parseSlots(undefined, alive)).toEqual({ busy: 0, total: 0 });
        expect(parseSlots('{bad', alive)).toEqual({ busy: 0, total: 0 });
    });
});

describe('classifyDaemon', () => {
    it('is not installed without a plist, whatever else holds', () => {
        expect(classifyDaemon(snap({ installed: false, loaded: false })).kind).toBe('not-installed');
    });

    it('is unloaded when launchd does not know the job', () => {
        expect(classifyDaemon(snap({ loaded: false })).kind).toBe('unloaded');
    });

    it('fails on a non-zero launcher exit code', () => {
        expect(classifyDaemon(snap({ lastExitCode: 1 })).kind).toBe('failing');
    });

    it('fails when the last log line is not a completed pass and no reconciler runs', () => {
        expect(classifyDaemon(snap({ lastLogLine: 'Error: boom' })).kind).toBe('failing');
        expect(classifyDaemon(snap({ lastLogLine: 'Error: boom', reconcilerAlive: true })).kind).toBe('idle');
    });

    it('does not treat a blocked task as a daemon failure', () => {
        expect(classifyDaemon(snap({ lastLogLine: 'dispatch.ts: pass 1 complete — outcome=blocked (T-1: x)' })).kind).toBe('idle');
    });

    it('does not fail when a concurrent trigger logs after the completed pass', () => {
        const line = 'dispatch.ts: another reconciler pass is already running (pid 42); exiting.';
        expect(classifyDaemon(snap({ lastLogLine: line })).kind).toBe('idle');
        expect(classifyDaemon(snap({ lastLogLine: 'dispatch.ts: draining — re-running one pass for the next Queued task.' })).kind).toBe('idle');
    });

    it('is working while a slot has a live worker, even with an old log', () => {
        expect(classifyDaemon(snap({ busySlots: 2, logAgeSec: 9999 }))).toEqual({ kind: 'working', busy: 2, total: 3 });
    });

    it('is stale when the log is older than twice the run interval', () => {
        expect(classifyDaemon(snap({ logAgeSec: 601 })).kind).toBe('stale');
        expect(classifyDaemon(snap({ logAgeSec: 599 })).kind).toBe('idle');
        expect(classifyDaemon(snap({ runIntervalSec: undefined, logAgeSec: 601 })).kind).toBe('stale');
    });

    it('is not stale while a reconciler runs', () => {
        expect(classifyDaemon(snap({ logAgeSec: 9999, reconcilerAlive: true })).kind).toBe('idle');
    });

    it('is idle when the daemon never wrote a log', () => {
        expect(classifyDaemon(snap({ lastLogLine: undefined, logAgeSec: undefined })).kind).toBe('idle');
    });
});

describe('daemonLabel and daemonColor', () => {
    it('label and color each state', () => {
        expect(daemonLabel({ kind: 'working', busy: 2, total: 3 })).toBe('working 2/3');
        expect(daemonColor({ kind: 'working', busy: 2, total: 3 })).toBe('yellow');
        expect(daemonLabel({ kind: 'stale' })).toBe('stale');
        expect(daemonColor({ kind: 'stale' })).toBe('#ff8700');
        expect(daemonLabel({ kind: 'not-installed' })).toBe('not installed');
        expect(daemonColor({ kind: 'not-installed' })).toBe('gray');
        expect(daemonColor({ kind: 'unloaded' })).toBe('blue');
        expect(daemonColor({ kind: 'failing' })).toBe('red');
        expect(daemonColor({ kind: 'idle' })).toBe('green');
    });
});
