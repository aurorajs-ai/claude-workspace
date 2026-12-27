# claude-workspace

A terminal workspace for Claude Code on macOS, with two commands:

- `claude-monitor`: a live dashboard of the Claude Code sessions running on this Mac.
- `claude-workspace`: opens the monitor above the Backlog.md board in Ghostty.

## claude-monitor at a glance

The monitor shows which session works, which one waits for you, and where each one works. Press `Enter` on a session to jump to its Ghostty tab. The help line also shows the project and the state of its Backlog.md dispatcher daemon.

```
┌──────────────────────────────────────────────────────────────────────┐
│     STATUS   SESSION          WAITING FOR         LOCATION           │
│──────────────────────────────────────────────────────────────────────│
│› ○  idle     T-127                                aurora-catalyst    │
│  ●  waiting  T-221            permission prompt   ⎇ task+T-221       │
│  ✢  busy     T-132                                ⎇ T-132/backend    │
└──────────────────────────────────────────────────────────────────────┘
1–3 of 7 · ↑/↓ select · enter focus…  Project: catalyst  Daemon: ● idle
```

## Requirements

- macOS.
- Node.js 22 or later, and pnpm.
- Claude Code with the `claude agents --json` command.
- Ghostty, for the focus action and for `claude-workspace`. The rest of the monitor works in any terminal.
- `claude-workspace` only: Backlog.md (`backlog` on the `PATH`; a project with Aurora Guild has its own), and Accessibility permission for Ghostty in System Settings → Privacy & Security → Accessibility.

## Installation

Clone the repository, build it and link both commands into a folder on your `PATH`:

```bash
git clone https://github.com/syscover/claude-workspace.git
cd claude-workspace
pnpm install
pnpm build
mkdir -p ~/.local/bin
ln -sf "$PWD/dist/cli.js" ~/.local/bin/claude-monitor
ln -sf "$PWD/bin/claude-workspace" ~/.local/bin/claude-workspace
```

`~/.local/bin` must be on the `PATH`. If it is not, add this line to `~/.zshrc`:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

To install a specific version, clone its tag, for example `git clone --branch v0.3.0 …`. The versions are listed on the [tags page](https://github.com/syscover/claude-workspace/tags).

### Update

```bash
cd claude-workspace
git pull
pnpm install
pnpm build
```

The links point into the clone, so the commands use the new version right after the build. The same applies after a local code change: run `pnpm build` again.

## claude-monitor

```bash
claude-monitor
```

The app opens in the alternate screen, like `vim` or `less`, and fills the whole terminal. When you quit, the terminal shows its previous content again.

### Keys

| Key | Action |
| --- | --- |
| `↑` / `↓` or `k` / `j` | Select a session |
| `Enter` | Focus the Ghostty tab of the selected session |
| `q` | Quit |

### Columns

| Column | Content |
| --- | --- |
| STATUS | `idle` (finished, waits for your next message), `waiting` (stopped until you answer, for example a permission prompt) or `busy` (working, animated spinner) |
| SESSION | The session name. Use `claude -n <name>` or `/rename` to give it a useful one |
| WAITING FOR | Why a `waiting` session stopped |
| LOCATION | The folder where the session works now. `⎇ name` is a worktree under `.claude/worktrees/`; otherwise the folder name |

The list shows `idle` first, then `waiting`, then `busy`: the sessions that need you are at the top. The selection follows the session, not the row, so a reorder does not move it to another session.

When the sessions do not fit, the table scrolls with the selection and the help line shows the visible range, for example `1–6 of 9`. The table needs 5 fixed rows (borders, titles, separator and help line); the rest are sessions.

### Daemon status

The right side of the help line shows `Project: <name>  Daemon: ● <state>` for the Backlog.md dispatcher daemon of the folder where the monitor runs: the launchd agent `dev.aurora.backlog-dispatch.<name>` that `pnpm backlog:daemon install` creates in catalyst. It refreshes every 5 s. When the line is too narrow, the help text truncates and the status stays whole.

| Dot | State | Meaning |
| --- | --- | --- |
| gray | `not installed` | No agent has this repository as its working directory |
| blue | `unloaded` | The agent is installed but launchd has not loaded it |
| red | `failing` | The launcher exited with an error, or the last reconciler pass did not complete and no reconciler runs now |
| yellow | `working N/M` | N of the M worktree slots have a live worker |
| orange | `stale` | The reconciler log has not changed for more than twice the agent's interval (10 min by default) and no reconciler runs now |
| green | `idle` | Loaded and healthy, nothing running |

The states are checked in this order and the first one that holds wins. A pass whose outcome is `blocked` or `waiting` is a task state, not a daemon failure.

### Notifications

When a session changes to `waiting` or to `idle`, macOS shows a notification with a sound. The sessions found at startup do not notify.

## claude-workspace

```bash
claude-workspace [-w|--window] [--web] [board-folder]
```

It opens the monitor at the top, with a fixed height, and `backlog board` below it, in the rest of the usable height. Both go on the screen of the frontmost Ghostty window, and both run in the board folder, so the monitor shows that project's daemon. If the folder has no `backlog/` or `.backlog/` directory, the command stops with an error and opens nothing.

In a project with [Aurora Guild](https://github.com/aurorajs-ai/guild) (`.guild/profile.yaml`) it runs `npx --no guild board` instead, which shows the tasks of the main branch from any branch and shares what you edit. The packages of the project must be installed. This runs code from the project, as `npm test` does, so use it only in projects that you trust.

| Option | Default | Meaning |
| --- | --- | --- |
| (none) | | Splits the terminal where you run it: the monitor runs in it, the board opens below. The window fills the usable screen. Quitting the monitor closes its pane |
| `-w`, `--window` | | Two new separate windows, stacked. Works outside a terminal too, for example from a launcher |
| `--web` | | Opens the board in the browser: `backlog browser`, or `npx --no guild board --web` in a project with Aurora Guild. Its server runs in the place of the board; `Ctrl+C` there stops it. With another board open, it asks for permission to use the next port |
| `board-folder` | the current folder | Project whose Backlog.md board opens |
| `MONITOR_HEIGHT` | `228` | Height of the monitor in points, as a window with its title bar |

The split pane has no title bar, so it gets `MONITOR_HEIGHT` minus an estimated 28 pt title bar. In both modes the default height fits 6 sessions with the current Ghostty font. If you change the font size, measure again:

```bash
MONITOR_HEIGHT=250 claude-workspace
```

## How it works

- **Sessions.** `claude agents --json` gives the status, the name and the process of each live session, interactive or background, in about 0.15 s. The monitor reads it every 1.5 s.
- **Real folder.** `claude agents` reports the folder where the session started, not the current one. A `cd` into a worktree only shows in the session transcript, so the monitor reads the last `cwd` from `~/.claude/projects/<encoded start folder>/<sessionId>.jsonl`. The folder updates when the session writes to its transcript.
- **Focus.** `ps` gives the `tty` of the session process. A background session runs in a pty of the Claude daemon, so the monitor walks up to the daemon and takes the `tty` of the process named in its `--spawned-by`: the tab where you talk to the session. Ghostty's AppleScript finds the terminal with that `tty` and focuses it. `src/ghostty.ts` is the only terminal-specific file: another terminal needs only a new version of it.
- **Daemon.** The monitor resolves the main checkout of its folder (`git rev-parse --git-common-dir`, so a worktree counts as its repository) and looks for the plist in `~/Library/LaunchAgents/dev.aurora.backlog-dispatch.*.plist` whose `WorkingDirectory` is that checkout. `launchctl print` gives the loaded state, the last exit code and the interval; `.backlog/.dispatch/reconciler.log` gives the last pass and its age; `.backlog/.dispatch/slots.json` gives the workers, whose pids must be alive; `ps` tells whether a reconciler (`scripts/backlog/dispatch.ts`) of that repository runs now. It only reads; it never changes the daemon.
- **Workspace.** In split mode the script finds its own Ghostty terminal by its `tty`, splits it and then replaces itself with the monitor (`exec claude-monitor`). Ghostty opens the windows and creates the split; System Events moves the windows, because Ghostty's AppleScript does not expose window position. In `--window` mode, macOS can push the monitor below a menu bar that `visibleFrame` does not report, so the script reads where the monitor really landed and puts the board right below it.
- **Split versus windows.** Ghostty resizes splits proportionally. If you change the height of the split window, the monitor gains or loses rows and stops showing exactly 6 sessions. Separate windows keep the monitor height fixed.

## Development

```bash
pnpm dev     # run from source with tsx
pnpm test    # vitest: layout, ordering, transitions, real-folder parsing, daemon state
pnpm build   # compile to dist/
```

| File | Role |
| --- | --- |
| `src/sessions.ts` | Reads sessions, real folders and terminals; ordering and state transitions |
| `src/daemon.ts` | Finds the project's dispatcher daemon and classifies its state |
| `src/layout.ts` | Column widths for the terminal width, and the scroll window |
| `src/ghostty.ts` | Focuses a Ghostty terminal by `tty` |
| `src/notify.ts` | macOS notifications |
| `src/app.tsx`, `src/cli.tsx` | The Ink interface |
| `bin/claude-workspace` | Window launcher |

## License

[Apache License 2.0](LICENSE)
