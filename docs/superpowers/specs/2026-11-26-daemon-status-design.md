# Backlog daemon status in the monitor footer

## Intent

The monitor sits above the Backlog.md board of a project. That project's board is driven by a
dispatcher daemon (the launchd agent `dev.aurora.backlog-dispatch.<slug>` installed by catalyst's
`pnpm backlog:daemon install`). Today nothing on screen says which project the workspace belongs to
or whether its daemon is alive, so a stopped or failing daemon goes unnoticed until queued tasks
pile up.

Separately, `claude-workspace` hard-codes its board folder to
`/Users/carlos/Projects/aurora/aurora-catalyst`, a folder that does not exist; the board only
loaded the right project because Ghostty fell back to another working directory.

## Goals

- Show `Project: <slug>  Daemon: ● <state>` on the right side of the existing help line.
- Classify the daemon into six states, each with a colored dot.
- `claude-workspace` opens the board and the monitor in the folder it runs from.

## Non-goals and anti-goals

- No new rows: the monitor must keep showing as many sessions as today (anti-goal: losing a row).
- No changes to catalyst's dispatcher; the monitor only reads what it already writes.
- `outcome=blocked` / `outcome=waiting` passes are task states, not daemon failures.
- No controls (start/stop the daemon) from the monitor.

## Approaches

1. **Read the daemon of the monitor's own folder (chosen).** The monitor resolves the main checkout
   of `process.cwd()` and finds the installed plist whose `WorkingDirectory` is that checkout.
   `claude-workspace` starts the monitor in the board folder, so both always agree.
2. Discover every installed `dev.aurora.backlog-dispatch.*` agent and show all of them. Rejected:
   the footer has room for one, and the user wants the daemon of the project on screen.
3. Pass the project folder to `claude-monitor` as an argument. Rejected: duplicates what the working
   directory already says and can drift from the board folder.

Placement: right side of the help line (chosen by the user) instead of a header line.

## Design

### `claude-workspace`

- `BOARD_DIR` defaults to `$PWD`; the optional `board-folder` argument still overrides it.
- If the folder has neither `backlog/` nor `.backlog/`, print an error and exit 1 before opening
  anything.
- Both the monitor and `backlog board` start in that folder (split mode: the monitor is `exec`ed
  after `cd`-ing into it; window mode: already the window's initial working directory).

### Project resolution (`src/daemon.ts`)

1. `git rev-parse --path-format=absolute --git-common-dir` in `process.cwd()`; the main checkout is
   its parent when it ends in `/.git`. Outside a git repo, the main checkout is `process.cwd()`.
2. Read `~/Library/LaunchAgents/dev.aurora.backlog-dispatch.*.plist` (`plutil -convert json -o -`)
   and pick the one whose `WorkingDirectory` equals the main checkout.
3. Project name: the slug of that agent's label (`dev.aurora.backlog-dispatch.<slug>`). With no
   agent, the slug rule applied to the folder name (lowercase, `[^a-z0-9-]` → `-`), the same rule
   as catalyst's `agentLabelFor`.

### Daemon state

Evaluated in this order; the first match wins.

| Dot color | State | Condition |
|---|---|---|
| gray | `not installed` | no matching plist |
| blue | `unloaded` | `launchctl print gui/<uid>/<label>` exits non-zero |
| red | `failing` | launchd's `last exit code` ≠ 0, or the last non-empty line of `.backlog/.dispatch/reconciler.log` is not a `dispatch.ts: pass N complete — outcome=…` line and no reconciler process is alive |
| yellow | `working N/M` | N slots in `.backlog/.dispatch/slots.json` have a `pid` that is alive; M is the slot count |
| orange | `stale` | `reconciler.log` modified more than 2 × `StartInterval` ago (fallback 600 s) and no reconciler process is alive |
| green | `idle` | otherwise |

A reconciler process is alive when the `ps` table has a command containing both
`scripts/backlog/dispatch.ts` and `<main checkout>/` (the tsx loader path in that command names the
repository). `dispatch.lock` is not used: it exists only while a pass holds the single-flight lock.

The classification is a pure function over a snapshot (`plist found`, `loaded`, `last exit code`,
`last log line`, `log age`, `live slot count`, `slot count`, `reconciler alive`), unit-tested with
vitest. The reads are a separate impure function.

### Refresh and rendering

- Refreshed every 5 s, independent of the 1.5 s session refresh; a read error shows `failing`
  with the message in the existing red message line.
- The help line becomes a row: help text on the left (`wrap="truncate"`, flexible), the daemon block
  on the right (`flexShrink={0}`), so a narrow terminal truncates the help before the status.
- Fix the clipped first character of the help line (`↑` renders cut in the current build).

### README

Update the `claude-workspace` options table (default folder is the current one), the monitor
section (footer daemon status and its states), and "How it works".

## Left to the builder

- Exact orange (Ink hex color, e.g. `#ff8700`) and blue shades.
- How `launchctl print` output is parsed (`last exit code = N`, `run interval = N seconds`).
- Cause of the clipped `↑`.
