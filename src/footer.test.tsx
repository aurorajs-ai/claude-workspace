import { renderToString } from 'ink';
import { describe, expect, it } from 'vitest';
import { Footer } from './footer.js';

describe('Footer', () => {
    it('keeps the daemon status on one row when it is wider than the space left', () => {
        const out = renderToString(
            <Footer help="↑/↓ select · enter focus · p punish · q quit" daemon={{ project: 'my-very-long-project-folder-name', state: { kind: 'working', busy: 2, total: 3 } }} />,
            { columns: 40 },
        );
        expect(out.split('\n')).toHaveLength(1);
    });

    it('truncates the help before the daemon status', () => {
        const out = renderToString(
            <Footer help="↑/↓ select · enter focus · p punish · q quit" daemon={{ project: 'catalyst', state: { kind: 'idle' } }} />,
            { columns: 60 },
        );
        expect(out).toContain('Project: catalyst  Daemon: ● idle');
        expect(out).toContain('…');
    });
});
