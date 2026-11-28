/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

/**
 * The significant digits PHP writes a float with (`precision = 14`).
 */
const PRECISION = 14;

/**
 * The exact decimal writing of a positive float: all its digits, and the position of the decimal point counted from
 * their start (`0.<digits> × 10^pointPosition`). A float is a whole number times a power of two, so its decimal
 * writing is finite.
 */
function exactDecimal(value: number): [string, number] {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);

    const bits = view.getBigUint64(0);
    const biasedExponent = Number((bits >> 52n) & 0x7ffn);
    const fraction = bits & 0xfffffffffffffn;
    const mantissa = biasedExponent === 0 ? fraction : fraction | 0x10000000000000n;
    const exponent = biasedExponent === 0 ? -1074 : biasedExponent - 1075;
    let digits: string;
    let pointPosition: number;

    if (exponent >= 0) {
        digits = (mantissa << BigInt(exponent)).toString();
        pointPosition = digits.length;
    } else {
        digits = (mantissa * 5n ** BigInt(-exponent)).toString();
        pointPosition = digits.length + exponent;
    }

    return [digits, pointPosition];
}

/**
 * The exact digits rounded to the precision, to the nearest and to the even digit when exactly half way — the
 * rounding of PHP. Trailing zeros are dropped.
 */
function roundedDecimal(exactDigits: string, exactPointPosition: number): [string, number] {
    let digits = exactDigits;
    let pointPosition = exactPointPosition;

    if (digits.length > PRECISION) {
        const kept = digits.slice(0, PRECISION);
        const next = digits.charCodeAt(PRECISION) - 48;
        const isHalfWay = next === 5 && /^0*$/.test(digits.slice(PRECISION + 1)) === true;
        const isLastOdd = (kept.charCodeAt(PRECISION - 1) - 48) % 2 === 1;
        const isRoundedUp = next > 5 || (next === 5 && (isHalfWay === false || isLastOdd === true));

        digits = kept;
        if (isRoundedUp === true) {
            digits = (BigInt(kept) + 1n).toString();
            if (digits.length > PRECISION) {
                digits = digits.slice(0, PRECISION);
                pointPosition += 1;
            }
        }
    }

    return [digits.replace(/0+$/, ''), pointPosition];
}

/**
 * A float written as PHP writes it when it casts it to a string: 14 significant digits, trailing zeros dropped,
 * the exponent form outside of `1.0E-4 … 1.0E+14` (`45.5`, `0.33333333333333`, `1.0E+25`).
 *
 * A float written in a SQL, the bounds of a tree: they are the same in PHP and here only when the float is written
 * the same way. The rounding is done on the exact value of the float, as PHP does it.
 */
export function phpFloat(value: number): string {
    let written: string;

    if (Number.isNaN(value) === true) {
        written = 'NAN';
    } else if (Number.isFinite(value) === false) {
        written = value > 0 ? 'INF' : '-INF';
    } else if (value === 0) {
        written = Object.is(value, -0) === true ? '-0' : '0';
    } else {
        const [exactDigits, exactPointPosition] = exactDecimal(Math.abs(value));
        const [digits, pointPosition] = roundedDecimal(exactDigits, exactPointPosition);
        const exponent = pointPosition - 1;

        if (pointPosition < -3 || pointPosition > PRECISION) {
            const fraction = digits.length > 1 ? digits.slice(1) : '0';
            written = `${digits[0]}.${fraction}E${exponent < 0 ? '-' : '+'}${Math.abs(exponent)}`;
        } else if (pointPosition <= 0) {
            written = `0.${'0'.repeat(-pointPosition)}${digits}`;
        } else if (digits.length <= pointPosition) {
            written = `${digits}${'0'.repeat(pointPosition - digits.length)}`;
        } else {
            written = `${digits.slice(0, pointPosition)}.${digits.slice(pointPosition)}`;
        }

        if (value < 0) {
            written = `-${written}`;
        }
    }

    return written;
}
