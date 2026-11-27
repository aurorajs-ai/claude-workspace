import { describe, expect, it } from 'vitest';

import { titleSequence } from './title.js';

describe('titleSequence', () => {
    it('names the terminal after the project folder, like the board below it', () => {
        expect(titleSequence('/x/tradichem-production-planning')).toBe('\x1b]2;tradichem-production-planning - Monitor\x07');
    });

    it('uses the same slug as the footer, so no control character reaches the terminal', () => {
        expect(titleSequence('/x/Bad\x07Name')).toBe('\x1b]2;bad-name - Monitor\x07');
    });
});
