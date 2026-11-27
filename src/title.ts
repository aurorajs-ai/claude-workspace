import { slugFor } from './daemon.js';

/**
 * OSC 2 sequence that names the terminal after the project, as `backlog board` does below it
 * (`<project> - Board`); without it the tab shows the shell command, the same in every project.
 */
export function titleSequence(folder: string): string {
    return `\x1b]2;${slugFor(folder)} - Monitor\x07`;
}
