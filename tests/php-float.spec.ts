/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { phpFloat } from '../src/php-float';
import { fixture } from './support/fixture-helper';

/**
 * The floats as PHP writes them. `php-floats.json` holds `[value, (string) (float) value]` pairs measured with
 * PHP 8.5, `precision = 14`.
 */
describe('phpFloat', () => {
    it('writes the floats of the specification', () => {
        expect(phpFloat(1 / 3)).toBe('0.33333333333333');
        expect(phpFloat(2 / 3)).toBe('0.66666666666667');
        expect(phpFloat(0.5)).toBe('0.5');
        expect(phpFloat(1.5e-5)).toBe('1.5E-5');
        expect(phpFloat(1e25)).toBe('1.0E+25');
    });

    it('writes what is not a number as PHP does', () => {
        expect(phpFloat(Number.NaN)).toBe('NAN');
        expect(phpFloat(Number.POSITIVE_INFINITY)).toBe('INF');
        expect(phpFloat(Number.NEGATIVE_INFINITY)).toBe('-INF');
    });

    it('writes every measured float as PHP does', async () => {
        const pairs = await fixture<Array<[number, string]>>('php-floats.json');
        const gaps = pairs.filter(([value, written]) => phpFloat(value) !== written);

        expect(pairs.length).toBeGreaterThan(4000);
        expect(gaps).toEqual([]);
    });

    it.each([
        [123456789012345, '1.2345678901234E+14'],
        [123456789012335, '1.2345678901234E+14'],
        [123456789012355, '1.2345678901236E+14'],
        [12345678901234.5, '12345678901234'],
        [12345678901233.5, '12345678901234'],
        [1234567890123.25, '1234567890123.2'],
        [1234567890123.75, '1234567890123.8'],
        [10000000000000.5, '10000000000000'],
        [10000000000001.5, '10000000000002'],
        [99999999999999.5, '1.0E+14'],
        [99999999999998.5, '99999999999998'],
        [562949953421312.5, '5.6294995342131E+14'],
        [562949953421311.5, '5.6294995342131E+14'],
        [1000000000000.125, '1000000000000.1'],
        [1000000000000.375, '1000000000000.4'],
        [8.5e-320, '8.4999053710528E-320'],
        [123456789012345678, '1.2345678901235E+17'],
    ])('rounds a value half way at the 15th digit as PHP does: %d', (value, written) => {
        expect(phpFloat(value)).toBe(written);
    });
});
