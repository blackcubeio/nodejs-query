/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpTruthy, phpInteger, phpNumber } from '@blackcube/php-js-toolkit';
import { ColumnType } from './query.enums';
import { InvalidArgumentError, LogicError } from './query.errors';
import type { IColumnInfo } from './query.interfaces';

/**
 * A date with or without its time, as the server writes it: `2026-11-28`, `2026-11-28 10:20:30.123`.
 */
const DATE_TIME_PATTERN = /^(-?\d{4,})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?)?$/;

/**
 * A time of the day, as the server writes it: `10:20:30`, `10:20:30.123`.
 */
const TIME_PATTERN = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/;

/**
 * A time zone given by its offset: `+02:00`, `-05:30`.
 */
const OFFSET_PATTERN = /^([+-])(\d{2}):(\d{2})$/;

const MILLISECONDS_PER_MINUTE = 60000;

/**
 * The digits of an integer as a number when a number holds it exactly, as they are when it does not: beyond 2^53 a
 * number of JavaScript loses the last digits the 64 bits of the PHP keep.
 */
function exactInteger(digits: string): number | string {
    const integer = Number(digits);

    return Number.isSafeInteger(integer) === true ? integer : digits;
}

/**
 * A column of a table: what the server tells of it, and the conversion of a value read from it — the port of
 * `Yiisoft\Db\Schema\Column\AbstractColumn`. The class of a column goes with its type: an `IntegerColumn` for an
 * `INT`, a `DateTimeColumn` for a `DATETIME`.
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
}

/**
 * A column of integers: `TINYINT`, `SMALLINT`, `MEDIUMINT`, `INT`, `YEAR`, and a signed `BIGINT`
 * (`Yiisoft\Db\Schema\Column\IntegerColumn`).
 */
export class IntegerColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.INTEGER;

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
     * @param value the bytes the driver returns for a `BIT`, or a value of the PHP
     * @returns a number; the digits in a string for an integer beyond 2^53
     */
    phpTypecast(value: unknown): number | string | null {
        let typecast: number | string | null = null;

        if (value instanceof Uint8Array) {
            const hexadecimal = Buffer.from(value).toString('hex');

            typecast = exactInteger(hexadecimal === '' ? '0' : BigInt(`0x${hexadecimal}`).toString());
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
 */
export class DateTimeColumn extends AbstractColumn {
    protected static override readonly DEFAULT_TYPE: ColumnType = ColumnType.DATETIME;

    private readonly dbTimezone: string;

    constructor(type: ColumnType | null = null, info: IColumnInfo = {}) {
        super(type, info);
        this.dbTimezone = info.dbTimezone ?? 'UTC';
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
            const offset = this.shouldConvertTimezone() === true ? this.timezoneOffset() : 0;

            typecast = new Date(this.parse(value, offset) - offset * MILLISECONDS_PER_MINUTE);
        }

        return typecast;
    }

    /**
     * The milliseconds of a fraction of second: `123456` → 123, `5` → 500.
     */
    protected milliseconds(fraction: string | undefined): number {
        return Number((fraction ?? '').padEnd(3, '0').slice(0, 3));
    }

    /**
     * The instant a date tells when it is read as UTC, in milliseconds. A time alone is set on the current day of
     * the time zone of the column.
     *
     * @param offset the offset of the time zone of the column, in minutes
     * @throws InvalidArgumentError when the string is not a date of the server
     */
    protected parse(value: string, offset: number): number {
        const dateTime = DATE_TIME_PATTERN.exec(value);
        const time = dateTime === null ? TIME_PATTERN.exec(value) : null;
        const moment = new Date(0);

        if (dateTime !== null) {
            moment.setUTCFullYear(Number(dateTime[1]), Number(dateTime[2]) - 1, Number(dateTime[3]));
            moment.setUTCHours(Number(dateTime[4] ?? 0), Number(dateTime[5] ?? 0), Number(dateTime[6] ?? 0), this.milliseconds(dateTime[7]));
        } else if (time !== null) {
            const today = new Date(Date.now() + offset * MILLISECONDS_PER_MINUTE);

            moment.setUTCFullYear(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
            moment.setUTCHours(Number(time[1]), Number(time[2]), Number(time[3]), this.milliseconds(time[4]));
        } else {
            throw new InvalidArgumentError(`Wrong date value for ${this.getType()} column: "${value}".`);
        }

        return moment.getTime();
    }

    /**
     * Whether a date read from the column is in the time zone of the column: every type but `DATE`.
     */
    protected shouldConvertTimezone(): boolean {
        return this.dbTimezone !== '' && this.getType() !== ColumnType.DATE;
    }

    /**
     * The offset of the time zone of the column, in minutes: `+02:00` → 120.
     *
     * @throws InvalidArgumentError when the time zone is neither UTC nor an offset
     */
    protected timezoneOffset(): number {
        const matches = OFFSET_PATTERN.exec(this.dbTimezone);
        let offset = 0;

        if (matches !== null) {
            offset = (matches[1] === '-' ? -1 : 1) * (Number(matches[2]) * 60 + Number(matches[3]));
        } else if (this.dbTimezone !== 'UTC' && this.dbTimezone !== 'Z') {
            throw new InvalidArgumentError(`Unsupported time zone "${this.dbTimezone}": UTC or an offset as +02:00 is expected.`);
        }

        return offset;
    }
}
