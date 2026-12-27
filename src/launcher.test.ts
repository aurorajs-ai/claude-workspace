import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const launcher = join(import.meta.dirname, '..', 'bin', 'claude-workspace');
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'claude-workspace-'));
  // A false osascript records its arguments, so no window opens.
  writeFileSync(join(folder, 'osascript'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$RECORD"\ncat > /dev/null\n');
  chmodSync(join(folder, 'osascript'), 0o755);
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** The command that the launcher gives to Ghostty for the board. */
function boardCommand(marker: string, ...options: string[]): string {
  const project = join(folder, 'project');
  mkdirSync(join(project, marker), { recursive: true });
  if (marker === '.guild') writeFileSync(join(project, '.guild', 'profile.yaml'), '');
  const record = join(folder, 'record');
  const env = { ...process.env, PATH: `${folder}:${process.env.PATH}`, RECORD: record };
  execFileSync(launcher, ['--window', ...options, project], { env });
  return readFileSync(record, 'utf8').trimEnd().split('\n').at(-1)!;
}

it.each([
  ['.guild', [], 'npx --no guild board'],
  ['.guild', ['--web'], 'npx --no guild board --web'],
  ['.backlog', [], 'backlog board'],
  ['.backlog', ['--web'], 'backlog browser'],
  ['backlog', ['--web'], 'backlog browser'],
])('in a project with %s and the options %j, it runs "%s"', (marker, options, command) => {
  expect(boardCommand(marker, ...options)).toBe(command);
});
