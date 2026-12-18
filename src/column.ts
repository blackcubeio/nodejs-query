/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpInteger, isPhpNumeric, isPhpTruthy, isPlainObject, phpFloatval, phpInteger, phpNumber } from '@blackcube/nodejs-php-compat';
import { JsonValue, Param } from './expression';
import { isExpression } from './is-expression';
import { ColumnType, DataType } from './query.enums';
import { InvalidArgumentError, LogicError } from './query.errors';
import type { IColumnInfo, IExpression } from './query.interfaces';

/**
 * A date with or without its time and its offset, as the server writes it or in ISO 8601: `2026-11-28`,
 * `2026-11-28 10:20:30.123`, `2026-11-28T10:20:30+02:00`.
 */
const DATE_TIME_PATTERN = /^(-?\d{4,})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?)?(?: ?(Z|[+-]\d{2}:?\d{2}))?$/;

/**
 * A time of the day, as the server writes it: `10:20:30`, `10:20:30.123`.
 */
const TIME_PATTERN = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/;

/**
 * A time zone given by its offset: `+02:00`, `-05:30`, `+0200`.
 */
const OFFSET_PATTERN = /^([+-])(\d{2}):?(\d{2})$/;

/**
 * A count of seconds with its fraction, as PHP writes a float: `1795861230.5`.
 */
const SECONDS_PATTERN = /^(-?)(\d+)\.(\d{1,6})$/;

const MILLISECONDS_PER_MINUTE = 60000;

/**
 * The largest and the smallest integer of the PHP, as floats and as the strings the PHP compares a text with.
 */
const INTEGER_LIMIT = 2 ** 63;

const INTEGER_MAX_DIGITS = '9223372036854775807';

const INTEGER_MIN_DIGITS = '-9223372036854775808';

/**
 * An instant: its milliseconds since the epoch, and the microseconds a `Date` does not hold.
 */
interface IInstant {
    milliseconds: number;
    microseconds: number;
}

/**
 * The digits of an integer as a number when a number holds it exactly, as they are when it does not: beyond 2^53 a
 * number of JavaScript loses the last digits the 64 bits of the PHP keep.
 */
function exactInteger(digits: string): number | string {
    const integer = Number(digits);

    return Number.isSafeInteger(integer) === true ? integer : digits;
}

/**
 * The digits of an integer as a value to write: a number when a number holds it exactly, a `bigint` when it does
 * not, written with all its digits in the SQL.
 */
function writtenInteger(digits: string): number | bigint {
    const integer = Number(digits);

    return Number.isSafeInteger(integer) === true ? integer : BigInt(digits);
}

/**
 * The integer some bytes hold, the first byte the highest.
 */
function bytesInteger(bytes: Uint8Array): string {
    const hexadecimal = Buffer.from(bytes).toString('hex');

    return hexadecimal === '' ? '0' : BigInt(`0x${hexadecimal}`).toString();
}

/**
 * What the PHP calls the type of a value in the error of a column: `array` for a list and for a plain object,
 * `boolean`, the class of an object.
 */
function typeName(value: unknown): string {
    let name: string = typeof value;

    if (Array.isArray(value) === true || isPlainObject(value) === true) {
        name = 'array';
    } else if (typeof value === 'object' && value !== null) {
        name = value.constructor.name;
    }

    return name;
}

/**
 * A column of a table: what the server tells of it, and the conversion of a value read from it or written to it —
 * the port of `Yiisoft\Db\Schema\Column\AbstractColumn`. The class of a column goes with its type: an
 * `IntegerColumn` for an `INT`, a `DateTimeColumn` for a `DATETIME`.
 */
export abstract class AbstractColumn {
    /**
     * The abstract type of a column of the class that is given none.
     */
    protected static readonly DEFAULT_TYPE: ColumnType = ColumnType.STRING;

    private readonly type: ColumnType;

    private readonly info: IColumnInfo;

    private columnDefault: unknown = null;

    /**
     * @param type the abstract type of the column, the one of its class when absent
     * @param info what is known of the column
     */
    constructor(type: ColumnType | null = null, info: IColumnInfo = {}) {
        this.type = type ?? (this.constructor as typeof AbstractColumn).DEFAULT_TYPE;
        this.info = { ...info };
    }

    /**
     * A value to write in the column, as the SQL takes it for the type of the column: the integer of a string for
     * an `INT`, the text of a date for a `DATETIME`. An expression comes back as it is. The name is the one of the
     * PHP.
     *
     * @throws InvalidArgumentError when the column cannot take a value of that type
     */
    abstract dbTypecast(value: unknown): unknown;

    /**
     * Set the default value of the column, already converted.
     */
    defaultValue(defaultValue: unknown): this {
        this.columnDefault = defaultValue;

        return this;
    }

    /**
     * Set what the server adds to the definition of the column: `on update current_timestamp()`.
     */
    extra(extra: string | null): this {
        this.info.extra = extra;

        return this;
    }

    getCheck(): string | null {
        return this.info.check ?? null;
    }

    getComment(): string | null {
        return this.info.comment ?? null;
    }

    /**
     * The type of the column as the server calls it: `int`, `varchar`, `datetime`.
     */
    getDbType(): string | null {
        return this.info.dbType ?? null;
    }

    /**
     * The default value of the column, converted as a value read from it; an expression for the ones the server
     * computes (`CURRENT_TIMESTAMP`); `null` when it has none.
     */
    getDefaultValue(): unknown {
        return this.columnDefault;
    }

    getExtra(): string | null {
        return this.info.extra ?? null;
    }

    getName(): string | null {
        return this.info.name ?? null;
    }

    /**
     * The number of digits after the decimal point.
     */
    getScale(): number | null {
        return this.info.scale ?? null;
    }

    getSize(): number | null {
        return this.info.size ?? null;
    }

    getType(): ColumnType {
        return this.type;
    }

    isAutoIncrement(): boolean {
        return this.info.autoIncrement ?? false;
    }

    /**
     * Whether the server computes the column from others.
     */
    isComputed(): boolean {
        return this.info.computed ?? false;
    }

    /**
     * Whether the column refuses `NULL`; `null` when it is not known.
     */
    isNotNull(): boolean | null {
        return this.info.notNull ?? null;
    }

    isPrimaryKey(): boolean {
        return this.info.primaryKey ?? false;
    }

    isUnique(): boolean {
        return this.info.unique ?? false;
    }

    isUnsigned(): boolean {
        return this.info.unsigned ?? false;
    }

    /**
     * A value read from the column, with the type the PHP gives it. The name is the one of the PHP.
     *
     * @param value what the driver returns for the column
     */
    abstract phpTypecast(value: unknown): unknown;

    /**
     * The error of a value the column cannot take, in the words of the PHP.
     */
    protected wrongType(value: unknown): InvalidArgumentError {
        return new InvalidArgumentError(`Wrong ${typeName(value)} value for ${this.type} column.`);
    }
}

/**
 * A column of integers: `TINYINT`, `SMALLINT`, `MEDIUMINT`, `INT`, `YEAR`, and a signed `BIGINT`
 * (`Yiisoft\Db\Schema\Column\IntegerColumn`).
 */
export class IntegerColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.INTEGER;

    /**
     * @returns an integer — a `bigint` beyond 2^53 —, the seconds of a date, `null` for an empty string
     */
    dbTypecast(value: unknown): number | bigint | IExpression | null {
        let typecast: number | bigint | IExpression | null = null;

        if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            typecast = value;
        } else if (typeof value === 'number' || (typeof value === 'string' && value !== '')) {
            typecast = writtenInteger(phpInteger(value));
        } else if (typeof value === 'boolean') {
            typecast = value === true ? 1 : 0;
        } else if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value instanceof Date) {
            typecast = Math.floor(value.getTime() / 1000);
        } else if (value !== null && value !== undefined && value !== '') {
            throw this.wrongType(value);
        }

        return typecast;
    }

    /**
     * @returns a number; the digits in a string for an integer beyond 2^53, that a number does not hold exactly
     */
    phpTypecast(value: unknown): number | string | null {
        return value === null || value === undefined ? null : exactInteger(phpInteger(value));
    }
}

/**
 * A column of integers beyond the 64 bits signed of the PHP — an unsigned `BIGINT`: read as a string, always
 * (`Yiisoft\Db\Schema\Column\BigIntColumn`).
 */
export class BigIntColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.BIGINT;

    /**
     * @returns an integer when the value is within the 64 bits signed, its text beyond them
     */
    dbTypecast(value: unknown): number | bigint | string | IExpression | null {
        let typecast: number | bigint | string | IExpression | null = null;

        if (typeof value === 'string') {
            typecast = this.dbTypecastString(value);
        } else if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            typecast = value;
        } else if (typeof value === 'number') {
            typecast = this.dbTypecastString(phpNumber(value));
        } else if (typeof value === 'boolean') {
            typecast = value === true ? 1 : 0;
        } else if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value instanceof Date) {
            typecast = Math.floor(value.getTime() / 1000);
        } else if (value !== null && value !== undefined) {
            throw this.wrongType(value);
        }

        return typecast;
    }

    phpTypecast(value: unknown): string | null {
        let typecast: string | null = null;

        if (typeof value === 'number') {
            typecast = phpNumber(value);
        } else if (typeof value === 'boolean') {
            typecast = value === true ? '1' : '';
        } else if (value !== null && value !== undefined) {
            typecast = String(value);
        }

        return typecast;
    }

    /**
     * A text as an integer when the PHP finds it within its integers — as a number for a numeric text, as a text
     * otherwise —, as it is when it does not.
     */
    protected dbTypecastString(value: string): number | bigint | string | null {
        let typecast: number | bigint | string | null = null;

        if (value !== '') {
            const float = phpFloatval(value);
            const isWithin = isPhpNumeric(value) === true
                ? INTEGER_LIMIT >= float && float >= -INTEGER_LIMIT
                : INTEGER_MAX_DIGITS >= value && value >= INTEGER_MIN_DIGITS;

            typecast = isWithin === true ? writtenInteger(phpInteger(value)) : value;
        }

        return typecast;
    }
}

/**
 * A column of text: `CHAR`, `VARCHAR`, `TEXT`, and `DECIMAL`, read as a string to keep its digits
 * (`Yiisoft\Db\Schema\Column\StringColumn` and `Yiisoft\Db\Mysql\Column\StringColumn`).
 */
export class StringColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.STRING;

    private readonly collation: string | null;

    private readonly characterSet: string | null;

    constructor(type: ColumnType | null = null, info: IColumnInfo = {}) {
        super(type, info);
        this.collation = info.collation ?? null;
        this.characterSet = info.characterSet ?? null;
    }

    /**
     * @returns the text of a number as the PHP writes it, `1` or `0` for a boolean
     */
    dbTypecast(value: unknown): unknown {
        let typecast: unknown = null;

        if (typeof value === 'string' || value instanceof Uint8Array || isExpression(value) === true) {
            typecast = value;
        } else if (typeof value === 'number') {
            typecast = phpNumber(value);
        } else if (typeof value === 'bigint') {
            typecast = value.toString();
        } else if (typeof value === 'boolean') {
            typecast = value === true ? '1' : '0';
        } else if (value !== null && value !== undefined) {
            throw this.wrongType(value);
        }

        return typecast;
    }

    getCharacterSet(): string | null {
        return this.characterSet;
    }

    getCollation(): string | null {
        return this.collation;
    }

    /**
     * @returns the value as it is
     */
    phpTypecast(value: unknown): string | null {
        return (value ?? null) as string | null;
    }
}

/**
 * An `ENUM` column (`Yiisoft\Db\Schema\Column\EnumColumn`). As in the PHP, where it is not the string column of
 * MySQL, it tells no character set.
 */
export class EnumColumn extends StringColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.ENUM;

    private readonly values: string[] | null;

    constructor(type: ColumnType | null = null, info: IColumnInfo = {}) {
        super(type, { ...info, characterSet: null });
        this.values = info.values ?? null;
    }

    /**
     * The values the column takes.
     *
     * @throws LogicError when the column was given none
     */
    getValues(): string[] {
        if (this.values === null) {
            throw new LogicError('Enum values have not been set.');
        }

        return this.values;
    }
}

/**
 * A `FLOAT` or `DOUBLE` column (`Yiisoft\Db\Schema\Column\DoubleColumn`).
 */
export class DoubleColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.DOUBLE;

    /**
     * @returns a number, the seconds of a date with their fraction, `null` for an empty string
     */
    dbTypecast(value: unknown): number | bigint | IExpression | null {
        let typecast: number | bigint | IExpression | null = null;

        if (typeof value === 'number' || typeof value === 'bigint') {
            typecast = value;
        } else if (typeof value === 'string' && value !== '') {
            typecast = phpFloatval(value);
        } else if (typeof value === 'boolean') {
            typecast = value === true ? 1 : 0;
        } else if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value instanceof Date) {
            typecast = value.getTime() / 1000;
        } else if (value !== null && value !== undefined && value !== '') {
            throw this.wrongType(value);
        }

        return typecast;
    }

    /**
     * @param value a number of the driver, or a numeric string
     */
    phpTypecast(value: unknown): number | null {
        let typecast: number | null = null;

        if (typeof value === 'number') {
            typecast = value;
        } else if (value !== null && value !== undefined) {
            typecast = Number(value);
        }

        return typecast;
    }
}

/**
 * A `BIT(1)` column, read as a boolean (`Yiisoft\Db\Schema\Column\BooleanColumn`).
 */
export class BooleanColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.BOOLEAN;

    /**
     * @returns what the PHP takes the value as, true or false; `null` for an empty string
     */
    dbTypecast(value: unknown): boolean | IExpression | null {
        let typecast: boolean | IExpression | null = null;

        if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value instanceof Uint8Array) {
            typecast = value.some((byte) => byte !== 0);
        } else if (value !== null && value !== undefined && value !== '') {
            typecast = isPhpTruthy(value);
        }

        return typecast;
    }

    /**
     * @param value the bytes the driver returns for a `BIT`, or a value of the PHP
     */
    phpTypecast(value: unknown): boolean | null {
        let typecast: boolean | null = null;

        if (value instanceof Uint8Array) {
            typecast = value.some((byte) => byte !== 0);
        } else if (value !== null && value !== undefined) {
            typecast = isPhpTruthy(value) === true && value !== '\0';
        }

        return typecast;
    }
}

/**
 * A `BIT` column of several bits, read as an integer (`Yiisoft\Db\Schema\Column\BitColumn`).
 */
export class BitColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.BIT;

    /**
     * @returns an integer — the one the bytes of a `BIT` hold —, `null` for an empty string
     */
    dbTypecast(value: unknown): number | bigint | IExpression | null {
        let typecast: number | bigint | IExpression | null = null;

        if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            typecast = value;
        } else if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value instanceof Uint8Array) {
            typecast = writtenInteger(bytesInteger(value));
        } else if (value !== null && value !== undefined && value !== '') {
            typecast = writtenInteger(phpInteger(value));
        }

        return typecast;
    }

    /**
     * @param value the bytes the driver returns for a `BIT`, or a value of the PHP
     * @returns a number; the digits in a string for an integer beyond 2^53
     */
    phpTypecast(value: unknown): number | string | null {
        let typecast: number | string | null = null;

        if (value instanceof Uint8Array) {
            typecast = exactInteger(bytesInteger(value));
        } else if (value !== null && value !== undefined) {
            typecast = exactInteger(phpInteger(value));
        }

        return typecast;
    }
}

/**
 * A column of bytes: `BINARY`, `VARBINARY`, `BLOB` (`Yiisoft\Db\Schema\Column\BinaryColumn`).
 */
export class BinaryColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.BINARY;

    /**
     * @returns a string and bytes bound as a large object, the text of a number
     */
    dbTypecast(value: unknown): unknown {
        let typecast: unknown = null;

        if (typeof value === 'string' || value instanceof Uint8Array) {
            typecast = new Param(value, DataType.LOB);
        } else if (typeof value === 'number') {
            typecast = phpNumber(value);
        } else if (typeof value === 'bigint') {
            typecast = value.toString();
        } else if (typeof value === 'boolean') {
            typecast = value === true ? '1' : '0';
        } else if (isExpression(value) === true) {
            typecast = value;
        } else if (value !== null && value !== undefined) {
            throw this.wrongType(value);
        }

        return typecast;
    }

    /**
     * @returns the bytes as the driver returns them
     */
    phpTypecast(value: unknown): unknown {
        return value ?? null;
    }
}

/**
 * A `JSON` column, decoded when it is read (`Yiisoft\Db\Schema\Column\JsonColumn`).
 */
export class JsonColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.JSON;

    /**
     * @returns the value to encode when the SQL is built
     */
    dbTypecast(value: unknown): IExpression | null {
        let typecast: IExpression | null = null;

        if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value !== null && value !== undefined) {
            typecast = new JsonValue(value, this.getDbType());
        }

        return typecast;
    }

    /**
     * @param value the JSON in a string; anything else comes back as it is
     * @throws InvalidArgumentError when the string is not a JSON
     */
    phpTypecast(value: unknown): unknown {
        let typecast: unknown = value ?? null;

        if (typeof value === 'string') {
            try {
                typecast = JSON.parse(value);
            } catch (error: unknown) {
                throw new InvalidArgumentError(error instanceof Error ? error.message : String(error), { cause: error });
            }
        }

        return typecast;
    }
}

/**
 * A `DATETIME`, `TIMESTAMP`, `DATE` or `TIME` column, read as a `Date` (`Yiisoft\Db\Schema\Column\DateTimeColumn`
 * and `Yiisoft\Db\Mysql\Column\DateTimeColumn`).
 *
 * The server writes a date without its time zone. A `DATETIME` is read as UTC; a `TIMESTAMP` in the time zone of the
 * session, which the server has converted it to; a `DATE` at midnight UTC; a `TIME` on the current day. A `Date`
 * holds the milliseconds: the microseconds of a `DATETIME(6)` are cut.
 *
 * A date to write is a `Date`, a count of seconds since the epoch — a number, or a string that holds one —, or a
 * string the server or ISO 8601 writes (`2026-11-28 10:20:30`, `2026-11-28T10:20:30+02:00`), read as UTC without
 * an offset. Any other string goes to the server as it is.
 */
export class DateTimeColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.DATETIME;

    private readonly dbTimezone: string;

    constructor(type: ColumnType | null = null, info: IColumnInfo = {}) {
        super(type, info);
        this.dbTimezone = info.dbTimezone ?? 'UTC';
    }

    /**
     * @returns the date as the server takes it for the type of the column, in the time zone of the column
     * @throws InvalidArgumentError when the value is no date, or a date out of what a `Date` holds
     */
    dbTypecast(value: unknown): string | IExpression | null {
        let typecast: string | IExpression | null = null;

        if (typeof value === 'string') {
            typecast = this.dbTypecastString(value);
        } else if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            typecast = this.dbTypecastDateTime({ milliseconds: Number(value) * 1000, microseconds: 0 });
        } else if (typeof value === 'number') {
            typecast = this.dbTypecastDateTime(this.secondsInstant(phpNumber(value)));
        } else if (value instanceof Date) {
            typecast = this.dbTypecastDateTime({ milliseconds: value.getTime(), microseconds: 0 });
        } else if (isExpression(value) === true) {
            typecast = value as IExpression;
        } else if (value !== null && value !== undefined) {
            throw this.wrongType(value);
        }

        return typecast;
    }

    /**
     * The time zone the server gives the dates of the column in.
     */
    getDbTimezone(): string {
        return this.dbTimezone;
    }

    /**
     * @param value the date as the server writes it; anything else comes back as it is
     * @throws InvalidArgumentError when the string is not a date of the server
     */
    phpTypecast(value: unknown): unknown {
        let typecast: unknown = value ?? null;

        if (typeof value === 'string') {
            const offset = this.shouldConvertTimezone() === true ? this.timezoneOffset(this.dbTimezone) : 0;
            const instant = this.instant(value, offset);

            if (instant === null) {
                throw new InvalidArgumentError(`Wrong date value for ${this.getType()} column: "${value}".`);
            }

            typecast = new Date(instant.milliseconds);
        }

        return typecast;
    }

    /**
     * An instant as the server takes it for the type of the column, in the time zone of the column.
     *
     * @throws InvalidArgumentError when a `Date` does not hold the instant, or for a type that is not a date
     */
    protected dbTypecastDateTime(instant: IInstant | null): string {
        const type = this.getType();
        const offset = this.shouldConvertTimezone() === true ? this.timezoneOffset(this.dbTimezone) : 0;
        const moment = new Date((instant?.milliseconds ?? Number.NaN) + offset * MILLISECONDS_PER_MINUTE);

        if (instant === null || Number.isNaN(moment.getTime()) === true) {
            throw new InvalidArgumentError(`Wrong date value for ${type} column.`);
        }

        const pad = (part: number, length = 2): string => String(part).padStart(length, '0');
        const day = `${pad(moment.getUTCFullYear(), 4)}-${pad(moment.getUTCMonth() + 1)}-${pad(moment.getUTCDate())}`;
        const time = `${pad(moment.getUTCHours())}:${pad(moment.getUTCMinutes())}:${pad(moment.getUTCSeconds())}`;
        const fraction = this.fraction(moment.getUTCMilliseconds(), instant.microseconds);
        let written: string;

        if (type === ColumnType.DATE) {
            written = day;
        } else if (type === ColumnType.TIME || type === ColumnType.TIMETZ) {
            written = `${time}${fraction}`;
        } else if (type === ColumnType.DATETIME || type === ColumnType.TIMESTAMP || type === ColumnType.DATETIMETZ) {
            written = `${day} ${time}${fraction}`;
        } else {
            throw new InvalidArgumentError(`Unsupported abstract column type ${type} for ${this.constructor.name} class.`);
        }

        return written;
    }

    /**
     * A string as a date for the server: a count of seconds, a date of the server or of ISO 8601 read as UTC without
     * an offset. `null` for an empty string; the string as it is when it is none of them.
     */
    protected dbTypecastString(value: string): string | null {
        let typecast: string | null = null;

        if (value !== '' && phpInteger(value) === value) {
            typecast = this.dbTypecastDateTime({ milliseconds: Number(value) * 1000, microseconds: 0 });
        } else if (value !== '' && phpNumber(phpFloatval(value)) === value) {
            typecast = this.dbTypecastDateTime(this.secondsInstant(value));
        } else if (value !== '') {
            const instant = this.instant(value, 0);

            typecast = instant === null ? value : this.dbTypecastDateTime(instant);
        }

        return typecast;
    }

    /**
     * The fraction of second the column keeps, by its size: none, the milliseconds, or the microseconds.
     */
    protected fraction(milliseconds: number, microseconds: number): string {
        const size = this.getSize();
        const digits = `${String(milliseconds).padStart(3, '0')}${String(microseconds).padStart(3, '0')}`;
        let fraction = `.${digits}`;

        if (size === 0) {
            fraction = '';
        } else if (size === 1 || size === 2 || size === 3) {
            fraction = `.${digits.slice(0, 3)}`;
        }

        return fraction;
    }

    /**
     * The instant a date tells: a date of the server or of ISO 8601, or a time alone, set on the current day. A
     * date without an offset is read in a time zone.
     *
     * @param zoneOffset the offset of that time zone, in minutes
     * @returns `null` when the string is no such date
     */
    protected instant(value: string, zoneOffset: number): IInstant | null {
        const dateTime = DATE_TIME_PATTERN.exec(value);
        const time = dateTime === null ? TIME_PATTERN.exec(value) : null;
        const moment = new Date(0);
        let instant: IInstant | null = null;

        if (dateTime !== null) {
            const offset = dateTime[8] === undefined ? zoneOffset : this.timezoneOffset(dateTime[8]);
            const fraction = (dateTime[7] ?? '').padEnd(6, '0');

            moment.setUTCFullYear(Number(dateTime[1]), Number(dateTime[2]) - 1, Number(dateTime[3]));
            moment.setUTCHours(Number(dateTime[4] ?? 0), Number(dateTime[5] ?? 0), Number(dateTime[6] ?? 0), Number(fraction.slice(0, 3)));
            instant = { milliseconds: moment.getTime() - offset * MILLISECONDS_PER_MINUTE, microseconds: Number(fraction.slice(3)) };
        } else if (time !== null) {
            const today = new Date(Date.now() + zoneOffset * MILLISECONDS_PER_MINUTE);
            const fraction = (time[4] ?? '').padEnd(6, '0');

            moment.setUTCFullYear(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
            moment.setUTCHours(Number(time[1]), Number(time[2]), Number(time[3]), Number(fraction.slice(0, 3)));
            instant = { milliseconds: moment.getTime() - zoneOffset * MILLISECONDS_PER_MINUTE, microseconds: Number(fraction.slice(3)) };
        }

        return instant;
    }

    /**
     * The instant of a count of seconds with its fraction, as the PHP reads it: the fraction is added to the
     * seconds whatever their sign.
     *
     * @returns `null` when the string is not seconds with at most six digits of fraction
     */
    protected secondsInstant(seconds: string): IInstant | null {
        const matches = SECONDS_PATTERN.exec(seconds);
        let instant: IInstant | null = null;

        if (matches !== null) {
            const fraction = matches[3].padEnd(6, '0');

            instant = {
                milliseconds: Number(`${matches[1]}${matches[2]}`) * 1000 + Number(fraction.slice(0, 3)),
                microseconds: Number(fraction.slice(3)),
            };
        }

        return instant;
    }

    /**
     * Whether a date of the column is in the time zone of the column: every type but `DATE`.
     */
    protected shouldConvertTimezone(): boolean {
        return this.dbTimezone !== '' && this.getType() !== ColumnType.DATE;
    }

    /**
     * The offset of a time zone, in minutes: `+02:00` → 120.
     *
     * @throws InvalidArgumentError when the time zone is neither UTC nor an offset
     */
    protected timezoneOffset(timezone: string): number {
        const matches = OFFSET_PATTERN.exec(timezone);
        let offset = 0;

        if (matches !== null) {
            offset = (matches[1] === '-' ? -1 : 1) * (Number(matches[2]) * 60 + Number(matches[3]));
        } else if (timezone !== 'UTC' && timezone !== 'Z') {
            throw new InvalidArgumentError(`Unsupported time zone "${timezone}": UTC or an offset as +02:00 is expected.`);
        }

        return offset;
    }
}
