/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { DateTimeColumn } from '../src/column';
import type { AbstractColumn } from '../src/column';
import type { Connection } from '../src/connection';
import { Expression, JsonValue, Param } from '../src/expression';
import { ColumnType } from '../src/query.enums';
import { InvalidArgumentError } from '../src/query.errors';
import type { TableSchema } from '../src/table-schema';
import { dbDescribe, testConnection } from './support/database-helper';
import { fixture } from './support/fixture-helper';

/**
 * A value with the type the PHP gives it: an integer and a float in a string, a list or a map in JSON, a date with
 * its instant in milliseconds, a bound parameter and a JSON value with what they hold.
 */
interface ITagged {
    t: string;
    v: unknown;
    ms?: string;
    type?: number | string | null;
}

interface IMeasuredCase {
    column: string;
    input: ITagged;
    output?: ITagged;
    error?: { class: string; message: string };
}

interface IMeasured {
    cases: IMeasuredCase[];
}

interface ISchemaMeasure {
    setup: string[];
    teardown: string[];
}

const TABLE = '{{%nodeQuerySchema}}';

/**
 * The day the PHP measured on: a time alone is set on the current day, there and here.
 */
const MEASURE_DAY = '2026-11-28';

/**
 * The integers the PHP writes as a date beyond the year 275760, the last one a `Date` holds: the port refuses them.
 */
const BEYOND_DATE = ['9007199254740993', '9223372036854775807'];

/**
 * The value a measure of the PHP stands for. An integer beyond 2^53 is a `bigint`.
 */
function valueOf(tagged: ITagged): unknown {
    let value: unknown = tagged.v;

    if (tagged.t === 'int') {
        value = Number.isSafeInteger(Number(tagged.v)) === true ? Number(tagged.v) : BigInt(tagged.v as string);
    } else if (tagged.t === 'float') {
        value = Number(tagged.v);
    } else if (tagged.t === 'list' || tagged.t === 'map') {
        value = JSON.parse(tagged.v as string);
    } else if (tagged.t === 'date') {
        value = new Date(Number(tagged.ms));
    } else if (tagged.t === 'expression') {
        value = new Expression(tagged.v as string);
    } else if (tagged.t === 'param') {
        value = new Param(valueOf(tagged.v as ITagged), tagged.type as number);
    } else if (tagged.t === 'json') {
        value = new JsonValue(valueOf(tagged.v as ITagged), tagged.type as string | null);
    }

    return value;
}

/**
 * A value in a text that tells its type, to compare two of them.
 */
function shown(value: unknown): string {
    let text: string;

    if (value instanceof Param) {
        text = `param(${shown(value.value)}, ${value.type})`;
    } else if (value instanceof JsonValue) {
        text = `json(${shown(value.value)}, ${value.type})`;
    } else if (value instanceof Expression) {
        text = `expression(${value.expression})`;
    } else if (value instanceof Date) {
        text = `date(${value.getTime()})`;
    } else if (typeof value === 'bigint') {
        text = `bigint(${value})`;
    } else {
        text = `${typeof value}(${JSON.stringify(value)})`;
    }

    return text;
}

/**
 * What a column gives for a value to write, or the error it raises, in a text.
 */
function typecast(column: AbstractColumn, value: unknown): string {
    let text: string;

    try {
        text = shown(column.dbTypecast(value));
    } catch (error: unknown) {
        text = error instanceof InvalidArgumentError ? `error(${error.message})` : `unexpected(${String(error)})`;
    }

    return text;
}

/**
 * What the PHP gives for a case, in the same text. Its error names a class of the PHP where the port names `Date`;
 * an error that is not the one of the column (a `TypeError` of the PHP itself) is an error of any message here.
 */
function expected(measured: IMeasuredCase, column: AbstractColumn, today: string): string {
    const isDate = column instanceof DateTimeColumn;
    const isBeyond = isDate === true && BEYOND_DATE.includes(String(measured.input.v)) === true && measured.input.t !== 'float';
    let text: string;

    if (measured.error !== undefined || isBeyond === true) {
        const isColumnError = measured.error?.class === 'InvalidArgumentException';

        text = isColumnError === true ? `error(${(measured.error?.message ?? '').replace('DateTimeImmutable', 'Date')})` : 'error';
    } else {
        const output = measured.output as ITagged;
        const isToday = isDate === true && measured.input.v === '10:20:30' && output.t === 'string';

        text = shown(isToday === true ? (output.v as string).replace(MEASURE_DAY, today) : valueOf(output));
    }

    return text;
}

/**
 * The conversion of a value to write against the PHP, on the columns of a real table: `php-dbtypecast.json` holds
 * what `dbTypecast()` of yiisoft/db 2.1.0 gives for 40 values on each of the 26 columns of the table of
 * `php-schema.json`.
 */
dbDescribe('values to write', () => {
    let measured: IMeasured;
    let schemaMeasure: ISchemaMeasure;
    let connection: Connection;
    let table: TableSchema;

    /**
     * A statement of the schema measure on tables of this suite: the suite of the schema drops and creates its own
     * while this one reads.
     */
    const own = (sql: string): string => sql.split('nodeQuerySchema').join('nodeQueryColumns');

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-dbtypecast.json');
        schemaMeasure = await fixture<ISchemaMeasure>('php-schema.json');
        connection = testConnection();

        for (const sql of schemaMeasure.setup) {
            await connection.createCommand(own(sql)).execute();
        }

        table = await connection.getTableSchema(own(TABLE), true) as TableSchema;
    });

    afterAll(async () => {
        for (const sql of schemaMeasure.teardown) {
            await connection.createCommand(own(sql)).execute();
        }

        await connection.close();
    });

    it('converts every measured value for every column as the PHP does', () => {
        const today = new Date().toISOString().slice(0, 10);
        const gaps = measured.cases
            .map((measuredCase) => {
                const column = table.getColumn(measuredCase.column) as AbstractColumn;
                const given = typecast(column, valueOf(measuredCase.input));
                const wanted = expected(measuredCase, column, today);
                const isSame = wanted === 'error' ? given.startsWith('error(') === true : given === wanted;

                return isSame === true ? null : `${measuredCase.column} ${shown(valueOf(measuredCase.input))}: ${given} instead of ${wanted}`;
            })
            .filter((gap) => gap !== null);

        expect(measured.cases.length).toBe(1040);
        expect(gaps).toEqual([]);
    });
});

/**
 * What the port adds to the dates to write, without a database.
 */
describe('dates to write', () => {
    it('writes a date in the time zone of the column, with the fraction its size keeps', () => {
        const date = new Date('2026-11-28T10:20:30.123Z');

        expect(new DateTimeColumn(ColumnType.DATETIME, { size: 0 }).dbTypecast(date)).toBe('2026-11-28 10:20:30');
        expect(new DateTimeColumn(ColumnType.DATETIME, { size: 3 }).dbTypecast(date)).toBe('2026-11-28 10:20:30.123');
        expect(new DateTimeColumn(ColumnType.TIMESTAMP, { dbTimezone: '-05:30' }).dbTypecast(date)).toBe('2026-11-28 04:50:30.123000');
        expect(new DateTimeColumn(ColumnType.DATE).dbTypecast(date)).toBe('2026-11-28');
        expect(new DateTimeColumn(ColumnType.TIME).dbTypecast(date)).toBe('10:20:30.123000');
    });

    it('reads back the date it has written', () => {
        const date = new Date('2026-07-01T23:59:59.999Z');
        const column = new DateTimeColumn(ColumnType.TIMESTAMP, { dbTimezone: '+03:00' });

        expect(column.phpTypecast(column.dbTypecast(date))).toEqual(date);
    });

    it('refuses a date a Date does not hold', () => {
        expect(() => new DateTimeColumn().dbTypecast(new Date(Number.NaN))).toThrow(InvalidArgumentError);
        expect(() => new DateTimeColumn().dbTypecast(1e20)).toThrow(InvalidArgumentError);
    });
});
