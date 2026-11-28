/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpInteger } from './php-number';
import { QueryError } from './query.errors';

/**
 * Under this, PHP writes a float of a JSON in its exponent form.
 */
const SMALLEST_PLAIN_FLOAT = 1e-4;

/**
 * A string of a JSON as PHP writes it: the slash escaped, everything past ASCII as `\uXXXX`.
 */
function encodeString(value: string): string {
    return JSON.stringify(value)
        .replace(/\//g, '\\/')
        .replace(/[\u0080-￿]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * A number of a JSON as PHP writes it: the digits of an integer; the shortest digits of a float, in the exponent form
 * with at least one decimal (`1.0e+25`, `1.5e-7`) under `0.0001` and past the integers.
 */
function encodeNumber(value: number): string {
    let encoded: string;

    if (Number.isFinite(value) === false) {
        throw new QueryError('Inf and NaN cannot be JSON encoded');
    }

    if (isPhpInteger(value) === true) {
        encoded = BigInt(value).toString();
    } else if (Math.abs(value) < SMALLEST_PLAIN_FLOAT || Number.isInteger(value) === true) {
        const [mantissa, exponent] = value.toExponential().split('e');
        encoded = `${mantissa.includes('.') === true ? mantissa : `${mantissa}.0`}e${exponent}`;
    } else {
        encoded = String(value);
    }

    return encoded;
}

/**
 * A value as the `json_encode()` of PHP writes it with its default options: no space, the slashes escaped, the
 * characters past ASCII escaped, the floats in the PHP form. A list is written as an array, a plain object as an
 * object; a key whose value is `undefined` is left out.
 */
export function phpJsonEncode(value: unknown): string {
    let encoded: string;

    if (value === null || value === undefined) {
        encoded = 'null';
    } else if (typeof value === 'string') {
        encoded = encodeString(value);
    } else if (typeof value === 'number') {
        encoded = encodeNumber(value);
    } else if (typeof value === 'bigint') {
        encoded = value.toString();
    } else if (typeof value === 'boolean') {
        encoded = value === true ? 'true' : 'false';
    } else if (Array.isArray(value) === true) {
        encoded = `[${(value as unknown[]).map((item) => phpJsonEncode(item)).join(',')}]`;
    } else {
        const members = Object.entries(value as Record<string, unknown>)
            .filter(([, member]) => member !== undefined)
            .map(([key, member]) => `${encodeString(key)}:${phpJsonEncode(member)}`);
        encoded = `{${members.join(',')}}`;
    }

    return encoded;
}
