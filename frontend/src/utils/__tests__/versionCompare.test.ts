import { describe, expect, it } from 'vitest';
import { isNewerVersion } from '../versionCompare';

describe('isNewerVersion', () => {
    it.each([
        ['1.11.33', '1.11.32', true],
        ['1.12.0', '1.11.32', true],
        ['1.11.32', '1.11.32', false],
        ['1.11.31', '1.11.32', false],
    ])('%s newer than %s: %s', (latest, current, expected) => {
        expect(isNewerVersion(latest, current)).toBe(expected);
    });

    it.each([
        ['1.11.32', false],
        ['1.11.31', false],
        ['1.11.33', true],
        ['2.0.0', true],
    ])('compares a fork build (1.11.32-local1) by its release core against %s', (latest, expected) => {
        expect(isNewerVersion(latest, '1.11.32-local1')).toBe(expected);
    });
});
