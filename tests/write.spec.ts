/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { Command } from '../src/command';
import type { Connection } from '../src/connection';
import type { IColumnValues } from '../src/dml-query-builder';
import { Expression } from '../src/expression';
import { Query } from '../src/query';
import { QueryBuilder } from '../src/query-builder';
import { NotSupportedError } from '../src/query.errors';
import type { IBoundParams } from '../src/query.interfaces';
import { Quoter } from '../src/quoter';
import { dbDescribe, testConnection } from './support/database-helper';
import { fixture } from './support/fixture-helper';

interface IMeasuredCall {
    sql?: string;
    rawSql?: string;
    params?: Record<string, unknown>;
    result?: unknown;
    rows?: Array<Record<string, string | null>>;
    error?: { class: string; message: string };
}

interface IMeasured {
    setup: string[];
    teardown: string[];
    groups: Record<string, Record<string, IMeasuredCall>>;
}

const TABLE = '{{%nodeQueryWrites}}';

const PAIRS = '{{%nodeQueryWritesPairs}}';

const DATE = new Date('2026-11-28T10:20:30.123Z');

/**
 * The columns of the table a row comes back with after an upsert, the ones every driver gives alike.
 */
const SIMPLE = ['id', 'name', 'level', 'price', 'status'];

/**
 * A row as PDO gives it to the PHP: every value that is not `null` in a string. The port gives a number for a number.
 */
function inStrings(row: Record<string, unknown>): Record<string, string | null> {
    return Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value === null ? null : String(value)]));
}

/**
 * The commands that write against the PHP, on a real database: `php-write.json` holds what the same calls gave with
 * yiisoft/db-mysql 2.0.0 — SQL, raw SQL, parameters, result, and the rows of the tables after. The calls go by
 * groups, as they were measured; the tables are dropped and created before each group.
 */
dbDescribe('commands that write', () => {
    let measured: IMeasured;
    let connection: Connection;

    /**
     * What a command tells of itself, and the rows it changes when it is run.
     */
    async function told(command: Command, run = true): Promise<IMeasuredCall> {
        const result: IMeasuredCall = {
            sql: command.getSql(),
            rawSql: command.getRawSql(),
            params: command.getParams(),
        };

        if (run === true) {
            result.result = await command.execute();
        }

        return result;
    }

    /**
     * The SQL of an upsert that returns a row with its parameters, and what its command returns.
     */
    async function returning(
        table: string,
        columns: IColumnValues,
        update: IColumnValues | boolean,
        returned: string[] | null,
    ): Promise<IMeasuredCall> {
        const params: IBoundParams = {};
        const sql = await connection.getQueryBuilder().upsertReturning(table, columns, update, returned, params);

        return {
            sql,
            params: JSON.parse(JSON.stringify(params)) as Record<string, unknown>,
            result: inStrings(await connection.createCommand().upsertReturning(table, columns, update, returned)),
        };
    }

    async function names(): Promise<Array<Record<string, string | null>>> {
        const rows = await connection.createCommand(`SELECT [[id]], [[name]], [[level]], [[flag]], [[body]] FROM ${TABLE} ORDER BY [[id]]`).queryAll();

        return rows.map(inStrings);
    }

    async function pairRows(): Promise<Array<Record<string, string | null>>> {
        const rows = await connection.createCommand(`SELECT * FROM ${PAIRS} ORDER BY [[leftId]], [[rightId]]`).queryAll();

        return rows.map(inStrings);
    }

    async function rowA(): Promise<Array<Record<string, string | null>>> {
        const columns = '[[name]], [[level]], [[price]], [[ratio]], [[flag]], [[data]], [[dateCreate]], [[dateUpdate]], [[stamp]], [[day]], HEX([[payload]]) AS [[payload]], [[status]], [[big]], [[bigUnsigned]], [[code]], [[small]]';
        const rows = await connection.createCommand(`SELECT ${columns} FROM ${TABLE} WHERE [[name]] = 'a'`).queryAll();

        return rows.map(inStrings);
    }

    async function insertA(): Promise<Command> {
        return await connection.createCommand().insert(TABLE, {
            name: 'a',
            level: '12',
            price: 12.5,
            ratio: '1.5',
            flag: true,
            data: { a: 1, b: [1, 2] },
            dateCreate: DATE,
            stamp: '2026-11-28 10:20:30',
            day: DATE,
            payload: 'bin',
            status: 'draft',
            big: '9007199254740993',
            bigUnsigned: '18446744073709551615',
            code: 'x',
            small: 3,
        });
    }

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-write.json');
        connection = testConnection();

        // The PHP has one array for a list and for a map: without a parameter, its JSON writes an empty list.
        for (const call of Object.values(measured.groups).flatMap((group) => Object.values(group))) {
            if (Array.isArray(call.params) === true) {
                call.params = {};
            }
        }
    });

    beforeEach(async () => {
        for (const sql of measured.setup) {
            await connection.createCommand(sql).execute();
        }

        connection.getSchema().refresh();
    });

    afterAll(async () => {
        for (const sql of measured.teardown) {
            await connection.createCommand(sql).execute();
        }

        await connection.close();
    });

    it('inserts a row, each value converted by its column', async () => {
        const group = measured.groups.insert;
        const command = connection.createCommand();
        const query = new Query().select({ leftId: 'id', rightId: 'level', label: 'name' }).from(TABLE).andWhere({ name: 'a' });

        expect(await told(await insertA())).toEqual(group.row);
        expect(await told(await command.insert(TABLE, {}))).toEqual(group.empty);
        expect(await told(await command.insert(TABLE, { name: 'u', nope: '1' }), false)).toEqual(group.unknownColumn);
        expect(await told(await command.insert(TABLE, { '{{%nodeQueryWrites}}.[[name]]': 'q', '[[level]]': '3' }))).toEqual(group.qualified);
        expect(await told(await command.insert(TABLE, {
            name: 'e',
            dateCreate: new Expression('NOW()'),
            level: new Expression(':lvl + 1', { ':lvl': 4 }),
        }))).toEqual(group.expression);
        expect(await told(await command.insert(PAIRS, query))).toEqual(group.query);
        expect(await rowA()).toEqual(group.rowA.rows);
        expect(await names()).toEqual(group.names.rows);
        expect(await pairRows()).toEqual(group.pairs.rows);
    });

    it('inserts several rows at once, given by name or in lists', async () => {
        const group = measured.groups.insertBatch;
        const command = connection.createCommand();

        expect(await told(await command.insertBatch(TABLE, [{ name: 'b1', level: 1 }, { name: 'b2', level: '2' }]))).toEqual(group.named);
        expect(await told(await command.insertBatch(TABLE, [['b3', 3], ['b4', null]], ['name', 'level']))).toEqual(group.listed);
        expect(await told(await command.insertBatch(TABLE, []))).toEqual(group.empty);
        expect(await told(await command.insertBatch(TABLE, [{ name: 'b5', level: 5 }, { name: 'b6' }]), false)).toEqual(group.missing);
        expect(await names()).toEqual(group.names.rows);
    });

    it('updates the rows a condition gives, all of them without a condition', async () => {
        const group = measured.groups.update;
        const command = connection.createCommand();

        expect(await told(await insertA())).toEqual(group.seed);
        expect(await told(await command.insertBatch(TABLE, [{ name: 'b1', flag: 1 }, { name: 'b2', flag: 0 }]))).toEqual(group.seedOthers);
        expect(await told(await command.update(TABLE, { level: '20', price: 1.25, data: [1, 2], dateUpdate: DATE }, { name: 'a' }))).toEqual(group.row);
        expect(await told(await command.update(TABLE, { flag: false }))).toEqual(group.all);
        expect(await told(await command.update(TABLE, { level: 7 }, '[[name]] = :n', null, { ':n': 'b1' }))).toEqual(group.params);
        expect(await told(
            await command.update(TABLE, { level: new Expression('[[p]].[[leftId]]') }, `[[p]].[[label]] = ${TABLE}.[[name]]`, { p: PAIRS }),
            false,
        )).toEqual(group.from);
        expect(await rowA()).toEqual(group.rowA.rows);
        expect(await names()).toEqual(group.names.rows);
    });

    it('inserts a row or updates the one that holds the same unique values', async () => {
        const group = measured.groups.upsert;
        const command = connection.createCommand();

        expect(await told(await command.upsert(TABLE, { name: 'up', level: 1 }))).toEqual(group.insert);
        expect(await told(await command.upsert(TABLE, { name: 'up', level: 2 }))).toEqual(group.update);
        expect(await told(await command.upsert(TABLE, { name: 'up', level: 3 }, false))).toEqual(group.ignore);
        expect(await told(await command.upsert(TABLE, { name: 'up', level: 4 }, { level: '40', body: 'changed' }))).toEqual(group.columns);
        expect(await told(await command.upsert(TABLE, { level: 5 }), false)).toEqual(group.noUnique);
        expect(await told(await command.upsert(PAIRS, { leftId: 1, rightId: 2, label: 'x' }))).toEqual(group.pairs);
        expect(await told(await command.upsert(PAIRS, { leftId: 1, rightId: 2, label: 'y' }))).toEqual(group.pairsAgain);
        expect(await names()).toEqual(group.names.rows);
        expect(await pairRows()).toEqual(group.pairRows.rows);
    });

    it('gives the row an upsert has written, found by the identifier the server generates', async () => {
        const group = measured.groups.upsertReturning;
        const command = connection.createCommand();

        expect(await returning(TABLE, { name: 'ret', level: 1 }, true, SIMPLE)).toEqual(group.new);
        expect(await returning(TABLE, { name: 'ret', level: 2 }, true, SIMPLE)).toEqual(group.existing);
        expect(await returning(TABLE, { name: 'ret', level: 9 }, false, SIMPLE)).toEqual(group.ignore);
        expect(await returning(TABLE, { name: 'ret', level: 3 }, { name: 'ret', level: 30 }, SIMPLE)).toEqual(group.columns);
        expect(await returning(TABLE, { name: 'ret', level: 4 }, true, ['id'])).toEqual(group.id);
        expect(await command.upsertReturning(TABLE, { name: 'ret', level: 5 }, true, [])).toEqual({});
        expect(inStrings(await command.upsertReturningPks(TABLE, { name: 'ret', level: 6 }))).toEqual(group.pks.result);
        expect(await names()).toEqual(group.names.rows);
    });

    it('gives the row an upsert has written, found by its unique values', async () => {
        const group = measured.groups.upsertReturningPairs;
        const refused = connection.createCommand().upsertReturning(PAIRS, { leftId: null, rightId: 1 });
        const message = (group.nullKey.error as { message: string }).message;

        expect(await returning(PAIRS, { leftId: 5, rightId: 6, label: 'p' }, true, null)).toEqual(group.all);
        expect(await returning(PAIRS, { leftId: 5, rightId: 6, label: 'p2' }, true, ['leftId', 'rightId'])).toEqual(group.keys);
        await expect(refused).rejects.toThrow(NotSupportedError);
        await expect(connection.createCommand().upsertReturning(PAIRS, { leftId: null, rightId: 1 })).rejects.toThrow(message.slice(message.indexOf('::') + 2));
        expect(inStrings(await connection.createCommand().upsertReturningPks(PAIRS, { leftId: 5, rightId: 6, label: 'p3' }))).toEqual(group.pks.result);
        expect(await pairRows()).toEqual(group.pairRows.rows);
    });

    it('inserts a row and gives the values of its primary key', async () => {
        const group = measured.groups.insertReturningPks;
        const command = connection.createCommand();

        expect(await command.insertReturningPks(TABLE, { name: 'pk1' })).toEqual(group.generated.result);
        expect(await command.insertReturningPks(TABLE, { name: 'pk2' })).toEqual(group.generatedAgain.result);
        expect(await command.insertReturningPks(PAIRS, { leftId: 7, rightId: 8 })).toEqual(group.given.result);
        expect(await names()).toEqual(group.names.rows);
        expect(await pairRows()).toEqual(group.pairRows.rows);
    });

    it('refuses a query inserted in a table whose primary key the server does not generate', async () => {
        const query = new Query().select({ leftId: 'id', rightId: 'level' }).from(TABLE);

        await expect(connection.createCommand().insertReturningPks(PAIRS, query)).rejects.toThrow(NotSupportedError);
    });
});

/**
 * The SQL that writes without a schema: no value is converted.
 */
describe('SQL that writes, without a schema', () => {
    const queryBuilder = new QueryBuilder(new Quoter());

    it('writes the values as they are given', async () => {
        const params: IBoundParams = {};

        expect(await queryBuilder.insert('user', { name: 'a', level: '12', active: true }, params)).toBe('INSERT INTO `user` (`name`, `level`, `active`) VALUES (:qp0, :qp1, TRUE)');
        expect(await queryBuilder.update('user', { level: 3 }, { id: 1 })).toBe('UPDATE `user` SET `level`=3 WHERE `id` = 1');
        expect(await queryBuilder.upsert('user', { name: 'a' })).toBe('INSERT INTO `user` (`name`) VALUES (:qp0)');
        expect(await queryBuilder.insertBatch('user', [])).toBe('');
    });

    it('refuses a query that does not name what it selects', async () => {
        await expect(queryBuilder.insert('user', new Query().from('other'))).rejects.toThrow('Expected select query object with enumerated (named) parameters');
    });
});
