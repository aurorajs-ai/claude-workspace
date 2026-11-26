# Backlog Daemon Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show `Project: <slug>  Daemon: ● <state>` on the right of the monitor's help line, and make `claude-workspace` open the board of the folder it runs from.

**Architecture:** A new `src/daemon.ts` splits into pure parsers + a pure `classifyDaemon(snapshot)` (unit-tested) and one impure `readDaemon(cwd)` that gathers the snapshot from git, the LaunchAgents plists, `launchctl`, `ps` and `.backlog/.dispatch/`. `app.tsx` polls it every 5 s and renders it right-aligned in the existing help line. `bin/claude-workspace` defaults its folder to `$PWD`.

**Tech Stack:** TypeScript, Ink 7 / React 19, vitest, bash + AppleScript.

**Spec:** `docs/superpowers/specs/2026-11-26-daemon-status-design.md`

## Global Constraints

- No new rows in the monitor; the daemon status lives on the existing help line.
- Footer copy exactly: `Project: <slug>  Daemon: ● <state>` (two spaces before `Daemon:`).
- States, precedence and dot colors: `not installed` gray → `unloaded` blue → `failing` red → `working N/M` yellow → `stale` orange (`#ff8700`) → `idle` green.
- Label prefix `dev.aurora.backlog-dispatch.`; slug rule: lowercase basename, `[^a-z0-9-]` → `-`.
- Stale threshold: 2 × `run interval` from `launchctl print`, fallback 600 s.
- Daemon refresh every 5000 ms, independent of the 1500 ms session refresh.
- Never write to catalyst; read only.
- Code, comments and copy in English; 4-space indent, single quotes (existing style).

## Review Focus

- `reconciler.log` missing (fresh clone, daemon installed but never ran) → `idle`, never `failing` or `stale` (no log means no age to judge). Test in Task 1.
- `slots.json` missing or malformed → `working` count 0, no crash. Test in Task 1 (`parseSlots`).
- `launchctl print` shows `last exit code = (never exited)` → treated as 0. Test in Task 1.
- Monitor started outside any git repo (e.g. `~`) → project = folder slug, `not installed`, no error line. Covered in Task 2 manual check.
- Terminal narrower than help + status → status stays whole, help truncates. Covered in Task 3 manual check.

---

### Task 1: Pure daemon parsing and classification

**Files:**
- Create: `src/daemon.ts`
- Test: `src/daemon.test.ts`

**Interfaces:**
- Produces:
  - `type DaemonState = { kind: 'not-installed' } | { kind: 'unloaded' } | { kind: 'failing' } | { kind: 'working'; busy: number; total: number } | { kind: 'stale' } | { kind: 'idle' }`
  - `interface DaemonSnapshot { installed: boolean; loaded: boolean; lastExitCode: number; runIntervalSec: number | undefined; lastLogLine: string | undefined; logAgeSec: number | undefined; busySlots: number; totalSlots: number; reconcilerAlive: boolean }`
  - `slugFor(folder: string): string`
  - `parseLaunchctl(output: string): { lastExitCode: number; runIntervalSec: number | undefined }`
  - `parseSlots(json: string | undefined, isAlive: (pid: number) => boolean): { busy: number; total: number }`
  - `isPassComplete(line: string): boolean` — matches `/^dispatch\.ts: pass \d+ complete — outcome=/`
  - `classifyDaemon(s: DaemonSnapshot): DaemonState`
  - `daemonLabel(state: DaemonState): string` → `not installed`, `unloaded`, `failing`, `working 1/3`, `stale`, `idle`
  - `daemonColor(state: DaemonState): string` → `gray`, `blue`, `red`, `yellow`, `#ff8700`, `green`

- [ ] **Step 1: Write the failing tests** in `src/daemon.test.ts`, using a `snap(over: Partial<DaemonSnapshot>)` helper whose defaults are a healthy idle daemon (`installed: true, loaded: true, lastExitCode: 0, runIntervalSec: 300, lastLogLine: 'dispatch.ts: pass 1 complete — outcome=no-queued-task', logAgeSec: 60, busySlots: 0, totalSlots: 3, reconcilerAlive: false`):
  - `slugFor('/x/Aurora Catalyst')` → `'aurora-catalyst'`; `slugFor('/x/catalyst')` → `'catalyst'`.
  - `parseLaunchctl` on text containing `\tlast exit code = 78\n` and `\trun interval = 300 seconds\n` → `{ lastExitCode: 78, runIntervalSec: 300 }`; on `last exit code = (never exited)` with no interval → `{ lastExitCode: 0, runIntervalSec: undefined }`.
  - `parseSlots` with two slots, pids `10` (alive) and `null` → `{ busy: 1, total: 2 }`; with a dead pid `11` → busy 0; with `undefined` or `'{bad'` → `{ busy: 0, total: 0 }`.
  - `classifyDaemon`, one `it` per rule, each asserting `.kind`:
    - `installed: false` → `not-installed` (even with `loaded: false`).
    - `loaded: false` → `unloaded`.
    - `lastExitCode: 1` → `failing`.
    - `lastLogLine: 'Error: boom'`, `reconcilerAlive: false` → `failing`; same line with `reconcilerAlive: true` → `idle`.
    - `outcome=blocked (T-1: x)` last line → `idle` (task state, not a daemon failure).
    - `busySlots: 2` → `{ kind: 'working', busy: 2, total: 3 }`, and wins over a stale log.
    - `logAgeSec: 601`, `runIntervalSec: 300` → `stale`; `logAgeSec: 599` → `idle`; `runIntervalSec: undefined, logAgeSec: 601` → `stale` (fallback 600).
    - `logAgeSec: 9999, reconcilerAlive: true` → `idle`.
    - `lastLogLine: undefined, logAgeSec: undefined` (never ran) → `idle`.
  - `daemonLabel`/`daemonColor` for `working` → `'working 2/3'` / `'yellow'`, for `stale` → `'stale'` / `'#ff8700'`.

- [ ] **Step 2: Run** `pnpm test src/daemon.test.ts` — expected FAIL (module not found).

- [ ] **Step 3: Implement** the functions above in `src/daemon.ts`. `classifyDaemon` checks in spec order: not installed, unloaded, `lastExitCode !== 0`, last line present and not a pass-complete line and reconciler not alive → failing, `busySlots > 0` → working, `logAgeSec > 2 × (runIntervalSec ?? 300)` and reconciler not alive → stale, else idle.

- [ ] **Step 4: Run** `pnpm test` — expected all PASS.

- [ ] **Step 5: Commit** `git add src/daemon.ts src/daemon.test.ts && git commit -m "feat: classify the backlog dispatcher daemon state"`

### Task 2: Read the daemon snapshot from the machine

**Files:**
- Modify: `src/daemon.ts` (append)
- Modify: `src/sessions.ts` (export the existing `readProcesses` and the `Process` type)

**Interfaces:**
- Consumes: Task 1 functions; `readProcesses(): Promise<Map<number, Process>>` from `sessions.ts`.
- Produces: `interface DaemonInfo { project: string; state: DaemonState }` and `readDaemon(cwd: string): Promise<DaemonInfo>`.

- [ ] **Step 1: Implement `readDaemon(cwd)`**, all via `execFile` (promisified, like `sessions.ts`) and `node:fs/promises`; every individual read failure degrades to "absent", never throws:
  1. Main checkout: `git -C <cwd> rev-parse --path-format=absolute --git-common-dir`; strip a trailing `/.git`; on failure use `cwd`.
  2. List `~/Library/LaunchAgents/dev.aurora.backlog-dispatch.*.plist`; for each, `plutil -convert json -o - <file>` and keep the one whose `WorkingDirectory` equals the checkout. Project = label minus prefix, or `slugFor(checkout)` when none (→ `installed: false`, return early).
  3. `launchctl print gui/<process.getuid()>/<label>`: non-zero exit → `loaded: false`; else `parseLaunchctl(stdout)`.
  4. `<checkout>/.backlog/.dispatch/reconciler.log`: `stat` for `logAgeSec`; last non-empty line from the final 4 KiB (reuse the tail approach of `sessions.ts`'s `readTail`, made shareable if convenient).
  5. `slots.json` → `parseSlots(text, pid => { try { process.kill(pid, 0); return true } catch { return false } })`.
  6. `reconcilerAlive`: some `readProcesses()` command includes `scripts/backlog/dispatch.ts` and `${checkout}/`.

- [ ] **Step 2: Verify manually** with `pnpm tsx -e "import('./src/daemon.ts').then(async m => console.log(await m.readDaemon('/Users/carlos/Projects/aurora/catalyst')))"` — expected `{ project: 'catalyst', state: { kind: 'idle' } }` (or `working` if a task is running). Run again with `cwd` = `/Users/carlos/Projects/aurora/catalyst/.claude/worktrees/dispatch-a` → same project. Run with `cwd` = `$HOME` → `{ project: '<home folder slug>', state: { kind: 'not-installed' } }`.

- [ ] **Step 3: Run** `pnpm test && pnpm build` — PASS, no type errors.

- [ ] **Step 4: Commit** `git commit -am "feat: read the backlog daemon of the current project"` (add `src/daemon.ts`).

### Task 3: Footer rendering in the monitor

**Files:**
- Modify: `src/app.tsx` (state + 5 s effect next to the sessions effect; help line at the end of the JSX)

**Interfaces:**
- Consumes: `readDaemon`, `DaemonInfo`, `daemonLabel`, `daemonColor` from Task 1–2.

- [ ] **Step 1: Poll** — `const [daemon, setDaemon] = useState<DaemonInfo>()`; an effect mirroring the sessions one with `DAEMON_REFRESH_MS = 5000`, calling `readDaemon(process.cwd())`; on rejection set `{ project: slugFor(process.cwd()), state: { kind: 'failing' } }` and `setMessage('Cannot read daemon: …')`.

- [ ] **Step 2: Render** — replace the help `<Text>` with a `<Box>` row: left `<Box flexGrow={1} flexShrink={1}>` holding the existing dim help text with `wrap="truncate"`; right `<Box flexShrink={0}>` (only when `daemon` is set) rendering dim `Project: ` + `{project}` + dim `  Daemon: ` + `<Text color={daemonColor(state)}>●</Text>` + ` {daemonLabel(state)}`. Keep total height unchanged (`CHROME_ROWS` stays 5).

- [ ] **Step 3: Fix the clipped `↑`** — reproduce in Ghostty (`pnpm dev`), find the cause (likely the help line's first glyph being treated as width 1 vs 2, or the outer `Box width={columns}` overflowing by one column), fix it, and note the cause in the commit message.

- [ ] **Step 4: Verify manually** in Ghostty: `cd /Users/carlos/Projects/aurora/catalyst && pnpm --dir /Users/carlos/Projects/aurora/claude-workspace dev` shows `… q quit        Project: catalyst  Daemon: ● idle` with a green dot on the same line as the help; the session row count is the same as before; narrowing the window truncates the help, not the status; `↑` is whole.

- [ ] **Step 5: Run** `pnpm test && pnpm build`, then **commit** `git commit -am "feat: show the backlog daemon status in the monitor footer"`.

### Task 4: `claude-workspace` uses the current folder; README

**Files:**
- Modify: `bin/claude-workspace` (`BOARD_DIR` default, folder check, split-mode `cd`)
- Modify: `README.md` (options table, example footer, Columns/Footer section, How it works)

- [ ] **Step 1: Script** — `BOARD_DIR=$PWD` as default; after argument parsing resolve it with `BOARD_DIR=$(cd "$BOARD_DIR" && pwd)` (error + exit 1 if that fails); if neither `$BOARD_DIR/backlog` nor `$BOARD_DIR/.backlog` is a directory, print `claude-workspace: no Backlog.md board in <dir>` to stderr and exit 1; in split mode `cd "$BOARD_DIR"` before `exec claude-monitor`.

- [ ] **Step 2: Verify manually** — `cd ~ && claude-workspace` → error, nothing opens; `cd /Users/carlos/Projects/aurora/catalyst && claude-workspace` → board titled `catalyst - Board`, footer `Project: catalyst  Daemon: ● idle`; `claude-workspace -w /Users/carlos/Projects/aurora/catalyst` from `~` → same in two windows.

- [ ] **Step 3: README** — board-folder default becomes "the current folder"; add the footer to the ASCII example; add a "Daemon status" subsection with the six-state table (dot color, state, condition) from the spec; add a "How it works" bullet on how the project and daemon are found.

- [ ] **Step 4: Commit** `git add bin/claude-workspace README.md && git commit -m "feat: open the workspace on the current folder's board"`.
