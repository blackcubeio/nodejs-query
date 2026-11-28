/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { DateTimeColumn, EnumColumn, IntegerColumn, JsonColumn, StringColumn } from '../src/column';
import type { AbstractColumn } from '../src/column';
import type { Connection } from '../src/connection';
import { Expression } from '../src/expression';
import { ColumnType } from '../src/query.enums';
import { InvalidArgumentError, LogicError } from '../src/query.errors';
import type { TableSchema } from '../src/table-schema';
import { dbDescribe, testConnection } from './support/database-helper';
import { fixture } from './support/fixture-helper';

/**
 * A value with the type the PHP gives it: an integer and a float in a string, bytes in hexadecimal, a date with its
 * instant in milliseconds.
 */
interface ITagged {
    t: string;
    v: unknown;
    ms?: string;
}

interface IMeasuredTable {
    name: string;
    fullName: string;
    uniques: string[];
    indexes: Array<{ key: string; name: string }>;
    columns: Record<string, Record<string, unknown> & { defaultValue: ITagged }>;
    [key: string]: unknown;
}

interface IMeasured {
    timezone: string;
    setup: string[];
    teardown: string[];
    table: IMeasuredTable;
    pairs: IMeasuredTable;
    missing: null;
    unprefixed: string[];
    raw: Array<Record<string, ITagged>>;
    typed: Array<Record<string, ITagged>>;
}

const TABLE = '{{%nodeQuerySchema}}';

const PAIRS = '{{%nodeQuerySchemaPairs}}';

const MISSING = '{{%nodeQuerySchemaMissing}}';

const MILLISECONDS_PER_DAY = 86400000;

/**
 * The value a measure of the PHP stands for. An integer beyond 2^53 stays in its digits; a time alone is set on the
 * current day, as the PHP sets it on the day of the measure.
 */
function valueOf(tagged: ITagged, type: ColumnType | null = null): unknown {
    let value: unknown = tagged.v;

    if (tagged.t === 'int') {
        value = Number.isSafeInteger(Number(tagged.v)) === true ? Number(tagged.v) : tagged.v;
    } else if (tagged.t === 'float') {
        value = Number(tagged.v);
    } else if (tagged.t === 'bytes') {
        value = Buffer.from(tagged.v as string, 'hex');
    } else if (tagged.t === 'date' && type === ColumnType.TIME) {
        const today = Math.floor(Date.now() / MILLISECONDS_PER_DAY) * MILLISECONDS_PER_DAY;

        value = new Date(today + (Number(tagged.ms) % MILLISECONDS_PER_DAY));
    } else if (tagged.t === 'date') {
        value = new Date(Number(tagged.ms));
    } else if (tagged.t === 'array') {
        value = JSON.parse(tagged.v as string);
    } else if (tagged.t === 'expression') {
        value = new Expression(tagged.v as string);
    }

    return value;
}

/**
 * What a column tells of itself, in the shape of the measure.
 */
function described(column: AbstractColumn): Record<string, unknown> {
    return {
        class: column.constructor.name,
        name: column.getName(),
        type: column.getType(),
        dbType: column.getDbType(),
        size: column.getSize(),
        scale: column.getScale(),
        notNull: column.isNotNull(),
        primaryKey: column.isPrimaryKey(),
        autoIncrement: column.isAutoIncrement(),
        unsigned: column.isUnsigned(),
        unique: column.isUnique(),
        computed: column.isComputed(),
        comment: column.getComment(),
        extra: column.getExtra(),
        check: column.getCheck(),
        defaultValue: column.getDefaultValue(),
        values: column instanceof EnumColumn ? column.getValues() : null,
        collation: column instanceof StringColumn ? column.getCollation() : null,
        characterSet: column instanceof StringColumn ? column.getCharacterSet() : null,
    };
}

/**
 * What a table schema tells of itself, in the shape of the measure. The server gives the indexes in no order of
 * their own: they are sorted by name.
 */
function tableDescribed(table: TableSchema): Record<string, unknown> {
    return {
        name: table.getName(),
        schemaName: table.getSchemaName(),
        fullName: table.getFullName(),
        columnNames: table.getColumnNames(),
        primaryKey: table.getPrimaryKey(),
        uniques: [...table.getUniques().keys()].sort(),
        sequenceName: table.getSequenceName(),
        indexes: [...table.getIndexes()].map(([key, index]) => ({ key, ...index })).sort((left, right) => left.name.localeCompare(right.name)),
        columns: Object.fromEntries([...table.getColumns()].map(([name, column]) => [name, described(column)])),
    };
}

/**
 * A measured table as the port tells it: under the name the table has with the prefix of the connection, a default
 * value as a value, the indexes sorted by name.
 */
function expectedTable(measured: IMeasuredTable, rawName: string): Record<string, unknown> {
    const columns = Object.entries(measured.columns).map(([name, column]) => {
        const { hasDefaultValue, ...told } = column;

        return [name, { ...told, defaultValue: valueOf(column.defaultValue) }];
    });

    return {
        ...measured,
        name: rawName,
        fullName: rawName,
        uniques: [...measured.uniques].sort(),
        indexes: [...measured.indexes].sort((left, right) => left.name.localeCompare(right.name)),
        columns: Object.fromEntries(columns),
    };
}

/**
 * The schema against the PHP, on a real database: `php-schema.json` holds what yiisoft/db-mysql 2.0.0 reads of two
 * tables on MariaDB 13.0.2, with the statements that create and fill them. They are run again before each case. The
 * sizes of the integers (`int(11)`) and the `JSON` stored as a `LONGTEXT` are the ones of MariaDB.
 */
dbDescribe('schema', () => {
    let measured: IMeasured;
    let connection: Connection;

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-schema.json');
        connection = testConnection();
    });

    beforeEach(async () => {
        for (const sql of measured.setup) {
            await connection.createCommand(sql).execute();
        }

        connection.getSchema().refresh();
    });

    afterAll(async () => {
        for (const sql of [...measured.teardown, `DROP TABLE IF EXISTS ${MISSING}`]) {
            await connection.createCommand(sql).execute();
        }

        await connection.close();
    });

    it('reads the columns, the indexes and the primary key of a table as the PHP does', async () => {
        const table = await connection.getTableSchema(TABLE) as TableSchema;

        expect(tableDescribed(table)).toEqual(expectedTable(measured.table, connection.getQuoter().getRawTableName(TABLE)));
        expect(table.getColumn('id')).toBeInstanceOf(IntegerColumn);
        expect(table.getColumn('none')).toBeNull();
    });

    it('gives a primary key of several columns in the order of its index', async () => {
        const rawName = connection.getQuoter().getRawTableName(PAIRS);
        const table = await connection.getSchema().getTableSchema(PAIRS) as TableSchema;

        expect(tableDescribed(table)).toEqual(expectedTable(measured.pairs, rawName));
        expect((await connection.getTableSchema(rawName))?.getPrimaryKey()).toEqual(measured.unprefixed);
        expect((await connection.getSchema().getTablePrimaryKey(PAIRS))?.columnNames).toEqual(measured.pairs.primaryKey);
        expect([...(await connection.getSchema().getTableUniques(TABLE)).keys()].sort()).toEqual([...measured.table.uniques].sort());
    });

    it('gives null for a table that does not exist, and asks the server again', async () => {
        expect(await connection.getTableSchema(MISSING)).toBe(measured.missing);

        await connection.createCommand(`CREATE TABLE ${MISSING} ([[id]] INT NOT NULL PRIMARY KEY)`).execute();

        expect((await connection.getTableSchema(MISSING))?.getColumnNames()).toEqual(['id']);
    });

    it('keeps the schema it has read, until it is refreshed', async () => {
        const table = await connection.getTableSchema(PAIRS);

        await connection.createCommand(`ALTER TABLE ${PAIRS} ADD [[note]] VARCHAR(8) NULL`).execute();

        expect(await connection.getTableSchema(PAIRS)).toBe(table);
        expect((await connection.getTableSchema(PAIRS, true))?.getColumnNames()).toEqual(['leftId', 'rightId', 'label', 'note']);

        await connection.createCommand(`ALTER TABLE ${PAIRS} DROP [[note]]`).execute();
        connection.getSchema().refreshTableSchema(PAIRS);

        expect((await connection.getTableSchema(PAIRS))?.getColumnNames()).toEqual(['leftId', 'rightId', 'label']);
    });

    it('gives the schema it keeps without asking the server, and reads it again once the cache duration is past', async () => {
        const schema = connection.getSchema();

        expect(schema.getCacheDuration()).toBe(3600);
        expect(schema.getCachedTableSchema(PAIRS)).toBeNull();

        const table = await schema.getTableSchema(PAIRS);

        expect(schema.getCachedTableSchema(PAIRS)).toBe(table);
        expect(schema.getCachedTableSchema(connection.getQuoter().getRawTableName(PAIRS))).toBe(table);

        await connection.createCommand(`ALTER TABLE ${PAIRS} ADD [[note]] VARCHAR(8) NULL`).execute();
        schema.setCacheDuration(0);

        expect(schema.getCachedTableSchema(PAIRS)).toBe(table);
        expect((await schema.getTableSchema(PAIRS))?.getColumnNames()).toEqual(['leftId', 'rightId', 'label', 'note']);
        expect(schema.getCachedTableSchema(PAIRS)?.getColumnNames()).toEqual(['leftId', 'rightId', 'label', 'note']);

        schema.setCacheDuration(null);
        await connection.createCommand(`ALTER TABLE ${PAIRS} DROP [[note]]`).execute();

        expect((await schema.getTableSchema(PAIRS))?.getColumnNames()).toEqual(['leftId', 'rightId', 'label', 'note']);

        schema.setCacheDuration(3600);
    });

    it('converts the values read from a table as the PHP does', async () => {
        const table = await connection.getTableSchema(TABLE) as TableSchema;
        const rows = await connection.createCommand(`SELECT * FROM ${TABLE} ORDER BY [[id]]`).queryAll();
        const typecast = rows.map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, table.getColumn(name)?.phpTypecast(value)])));
        const expected = measured.typed.map((row) => Object.fromEntries(Object.entries(row).map(([name, tagged]) => [name, valueOf(tagged, table.getColumn(name)?.getType())])));

        expect(typecast).toEqual(expected);
        expect(typecast[0].dateCreate).toBeInstanceOf(Date);
        expect(typeof typecast[0].big).toBe('string');
        expect(typeof typecast[3].big).toBe('number');
        expect(typeof typecast[2].bigUnsigned).toBe('string');
    });

    it('reads a FLOAT as the server writes it, with a bound parameter too', async () => {
        const weight = await connection.createCommand(`SELECT [[weight]] FROM ${TABLE} WHERE [[id]] = :id AND [[name]] = :name`, { ':id': 1, ':name': 'a' }).queryScalar();

        expect(weight).toBe(Number(measured.typed[0].weight.v));
    });

    it('leaves a date, a JSON and an integer beyond 2^53 as the server writes them, out of the schema', async () => {
        const [row] = await connection.createCommand(`SELECT [[dateCreate]], [[stamp]], [[day]], [[data]], [[big]], [[price]] FROM ${TABLE} ORDER BY [[id]]`).queryAll();

        expect(row).toEqual({
            dateCreate: measured.raw[0].dateCreate.v,
            stamp: measured.raw[0].stamp.v,
            day: measured.raw[0].day.v,
            data: measured.raw[0].data.v,
            big: measured.raw[0].big.v,
            price: measured.raw[0].price.v,
        });
    });

    it('reads the time zone of the session and the version of the server', async () => {
        expect(await connection.getServerInfo().getTimezone()).toBe(measured.timezone);
        expect(await connection.getServerInfo().getVersion()).toMatch(/^\d+\.\d+/);
    });
});

/**
 * What a column refuses, without a database.
 */
describe('columns', () => {
    it('takes the abstract type of its class when it is given none', () => {
        expect(new IntegerColumn().getType()).toBe(ColumnType.INTEGER);
        expect(new DateTimeColumn().getType()).toBe(ColumnType.DATETIME);
        expect(new DateTimeColumn(ColumnType.DATE).getType()).toBe(ColumnType.DATE);
    });

    it('refuses a string that is not a date of the server, and a time zone that is not an offset', () => {
        expect(() => new DateTimeColumn().phpTypecast('yesterday')).toThrow(InvalidArgumentError);
        expect(() => new DateTimeColumn(null, { dbTimezone: 'Europe/Paris' }).phpTypecast('2026-01-01 00:00:00')).toThrow(InvalidArgumentError);
        expect(new DateTimeColumn(null, { dbTimezone: '-05:30' }).phpTypecast('2026-01-01 00:00:00')).toEqual(new Date('2026-01-01T05:30:00.000Z'));
    });

    it('refuses a string that is not a JSON, and the values of an enum that has none', () => {
        expect(() => new JsonColumn().phpTypecast('{')).toThrow(InvalidArgumentError);
        expect(() => new EnumColumn().getValues()).toThrow(LogicError);
    });
});
