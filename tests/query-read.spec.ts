/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { Query } from '../src/query';
import { SortDirection } from '../src/query.enums';
import { LogicError } from '../src/query.errors';
import type { IResultCallback, IRow } from '../src/query.interfaces';
import { dbDescribe, testConnection } from './support/database-helper';
import type { TestConnection } from './support/database-helper';
import { fixture } from './support/fixture-helper';

interface IMeasured {
    setup: string[];
    teardown: string[];
    calls: Record<string, { output: unknown }>;
}

const TABLE = '{{%nodeQueryReads}}';

/**
 * A value as PDO gives it to the PHP: a number in a string. A `Map` — what the port gives where the PHP gives an
 * array keyed by an index — becomes the list of its `[key, value]` pairs, the measure writes the keyed arrays so.
 */
function inStrings(value: unknown): unknown {
    let text: unknown = value;

    if (typeof value === 'number' || typeof value === 'bigint') {
        text = String(value);
    } else if (value instanceof Map) {
        text = [...value].map(([key, entry]) => [String(key), inStrings(entry)]);
    } else if (Array.isArray(value) === true) {
        text = (value as unknown[]).map(inStrings);
    } else if (typeof value === 'object' && value !== null) {
        text = Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, inStrings(entry)]));
    }

    return text;
}

/**
 * The `[key, value]` pairs of a measure, every key in a string: the PHP turns the key `'4'` of an array into `4`.
 */
function pairs(measured: unknown): unknown {
    return (measured as Array<[string | number, unknown]>).map(([key, value]) => [String(key), value]);
}

const named: IResultCallback = (rows: IRow[]) => rows.map((row) => `${String(row.name)}#${String(row.id)}`);

const labelled: IResultCallback = (rows: IRow[]) => rows.map((row) => ({ label: `${String(row.name)}#${String(row.id)}` }));

/**
 * The reading methods of a query against the PHP, on a real database: `php-read.json` holds what the same queries
 * gave with yiisoft/db 2.1.0 on the four rows of `php-schema.json`. The table is dropped, created and filled before
 * each case.
 */
dbDescribe('reading by a query', () => {
    let measured: IMeasured;
    let connection: TestConnection;

    function output(name: string): unknown {
        return measured.calls[name].output;
    }

    function rows(): Query {
        return new Query(connection).select(['id', 'name', 'tiny']).from(TABLE);
    }

    function names(): Query {
        return new Query(connection).select('name').from(TABLE);
    }

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-read.json');
        connection = testConnection();
    });

    beforeEach(async () => {
        for (const sql of measured.setup) {
            await connection.createCommand(sql).execute();
        }
    });

    afterAll(async () => {
        for (const sql of measured.teardown) {
            await connection.createCommand(sql).execute();
        }

        await connection.close();
    });

    it('gives all the rows, a list without an index', async () => {
        expect(inStrings(await rows().orderBy('id').all())).toEqual(output('all'));
        expect(await rows().andWhere({ name: 'zzz' }).all()).toEqual(output('allNone'));
        expect(inStrings(await rows().orderBy('id').resultCallback(named).all())).toEqual(output('allCallback'));
    });

    it('gives the rows by key, in their order, with an index', async () => {
        const byFunction = rows().orderBy('id').indexBy((row) => `${String(row.name)}-${String(row.id)}`);

        expect(inStrings(await rows().orderBy({ id: SortDirection.DESC }).indexBy('name').all())).toEqual(pairs(output('allIndexed')));
        expect(inStrings(await rows().orderBy({ id: SortDirection.DESC }).indexBy('id').all())).toEqual(pairs(output('allIndexedById')));
        expect(inStrings(await byFunction.all())).toEqual(pairs(output('allIndexedByFunction')));
        expect(inStrings(await rows().orderBy('id').indexBy('tiny').all())).toEqual(pairs(output('allIndexedTwice')));
        expect(inStrings(await rows().orderBy('id').indexBy('name').resultCallback(named).all())).toEqual(pairs(output('allIndexedCallback')));
        expect(await rows().orderBy('id').indexBy('name').all()).toBeInstanceOf(Map);
    });

    it('gives one row, null when there is none', async () => {
        expect(inStrings(await rows().andWhere({ name: 'c' }).one())).toEqual(output('one'));
        expect(await rows().andWhere({ name: 'zzz' }).one()).toBe(output('oneNone'));
        expect(await rows().andWhere({ name: 'c' }).resultCallback(labelled).one()).toEqual(output('oneLabelled'));
    });

    it('gives the first column of the rows, by key with an index', async () => {
        const qualified = new Query(connection).select('t.name').from({ t: TABLE }).orderBy('t.id').indexBy('t.tiny');
        const selected = new Query(connection).select(['name', 'tiny']).from(TABLE).orderBy('id').indexBy('tiny');
        const byFunction = new Query(connection).select(['name', 'id']).from(TABLE).orderBy('id').indexBy((row) => `k${String(row.id)}`);

        expect(await names().orderBy('id').column()).toEqual(output('column'));
        expect(await names().andWhere({ id: 99 }).column()).toEqual(output('columnNone'));
        expect(inStrings(await names().orderBy({ id: SortDirection.DESC }).indexBy('id').column())).toEqual(pairs(output('columnIndexed')));
        expect(inStrings(await qualified.column())).toEqual(pairs(output('columnIndexedQualified')));
        expect(inStrings(await selected.column())).toEqual(pairs(output('columnIndexedSelected')));
        expect(inStrings(await byFunction.column())).toEqual(pairs(output('columnIndexedByFunction')));
        expect(await names().andWhere({ id: 99 }).indexBy('id').column()).toEqual(output('columnIndexedNone'));
    });

    it('gives a scalar, and whether the query gives a row', async () => {
        expect(await names().andWhere({ id: 3 }).scalar()).toBe(output('scalar'));
        expect(await new Query(connection).select('body').from(TABLE).andWhere({ id: 3 }).scalar()).toBe(output('scalarNull'));
        expect(await names().andWhere({ id: 99 }).scalar()).toBe(output('scalarNone'));
        expect(await rows().andWhere({ name: 'c' }).exists()).toBe(output('exists'));
        expect(await rows().andWhere({ name: 'zzz' }).exists()).toBe(output('existsNone'));
    });

    it('counts the rows, without the sorts and the limit, a grouped query as a sub-query', async () => {
        const tinies = (): Query => new Query(connection).select('tiny').from(TABLE);
        const having = new Query(connection).select(['tiny', { n: 'COUNT(*)' }]).from(TABLE).groupBy('tiny').having('COUNT(*) > 1');

        expect(await rows().count()).toBe(output('count'));
        expect(await rows().count('[[small]]')).toBe(output('countColumn'));
        expect(await rows().andWhere({ tiny: 1 }).count()).toBe(output('countWhere'));
        expect(await rows().orderBy('id').limit(2).offset(1).count()).toBe(output('countLimited'));
        expect(await tinies().groupBy('tiny').count()).toBe(output('countGrouped'));
        expect(await tinies().distinct().count()).toBe(output('countDistinct'));
        expect(await having.count()).toBe(output('countHaving'));
        expect(await rows().andWhere({ id: 1 }).union(rows().andWhere({ id: 2 })).count()).toBe(output('countUnion'));
        expect(await rows().andWhere({ name: 'zzz' }).count()).toBe(output('countNone'));
    });

    it('gives the sum, the average, the smallest and the largest value, null when it is no number', async () => {
        expect(inStrings(await rows().sum('[[tiny]]'))).toBe(output('sum'));
        expect(Number(await rows().sum('[[ratio]]'))).toBe(Number(output('sumFloat')));
        expect(await rows().andWhere({ name: 'zzz' }).sum('[[tiny]]')).toBe(output('sumNone'));
        expect(inStrings(await rows().average('[[tiny]]'))).toBe(output('average'));
        expect(inStrings(await rows().min('[[tiny]]'))).toBe(output('min'));
        expect(inStrings(await rows().max('[[tiny]]'))).toBe(output('max'));
        expect(inStrings(await rows().max('[[price]]'))).toBe(output('maxDecimal'));
        expect(await rows().max('[[name]]')).toBe(output('maxText'));
        expect(inStrings(await new Query(connection).select('tiny').from(TABLE).groupBy('tiny').sum('[[tiny]]'))).toBe(output('sumGrouped'));
    });

    it('reads nothing when its execution is emulated, without a statement sent', async () => {
        const query = rows().emulateExecution();
        const sent = connection.getStatementCount();
        const emulated = {
            all: await query.all(),
            one: await query.one(),
            column: await query.column(),
            scalar: await query.scalar(),
            exists: await query.exists(),
            count: await query.count(),
            sum: await query.sum('[[tiny]]'),
            average: await query.average('[[tiny]]'),
            min: await query.min('[[tiny]]'),
            max: await query.max('[[tiny]]'),
        };

        expect(emulated).toEqual(output('emulated'));
        expect(connection.getStatementCount()).toBe(sent);
    });

    it('reads the rows one after the other, with their key', async () => {
        const read: unknown[] = [];
        const keyed: unknown[] = [];
        const labels: unknown[] = [];

        for await (const row of rows().orderBy('id').each()) {
            read.push(inStrings(row));
        }

        for await (const [key, row] of rows().orderBy({ id: SortDirection.DESC }).indexBy('name').each().entries()) {
            keyed.push([String(key), inStrings(row)]);
        }

        for await (const [key, row] of rows().orderBy('id').indexBy('name').resultCallback(labelled).each().entries()) {
            labels.push([String(key), row]);
        }

        expect(read).toEqual((output('each') as Array<[number, unknown]>).map(([, row]) => row));
        expect(keyed).toEqual(pairs(output('eachIndexed')));
        expect(labels).toEqual(pairs(output('eachLabelled')));
        expect(await rows().each().count()).toBe(output('eachCount'));
    });

    it('reads the rows by batches', async () => {
        const batches: unknown[] = [];
        const indexed: unknown[] = [];
        const called: unknown[] = [];
        const sizes: number[] = [];

        for await (const batch of rows().orderBy('id').batch(3)) {
            batches.push(inStrings(batch));
        }

        for await (const batch of rows().orderBy('id').batch(3).indexBy('name')) {
            indexed.push(inStrings(batch));
        }

        for await (const batch of rows().orderBy('id').batch(3).resultCallback(named)) {
            called.push(batch);
        }

        for await (const batch of rows().orderBy('id').batch(2)) {
            sizes.push((batch as unknown[]).length);
        }

        expect(batches).toEqual((output('batch') as Array<Array<[number, unknown]>>).map((batch) => batch.map(([, row]) => row)));
        expect(indexed).toEqual((output('batchIndexed') as unknown[]).map(pairs));
        expect(called).toEqual((output('batchCallback') as Array<Array<[number, unknown]>>).map((batch) => batch.map(([, row]) => row)));
        expect(sizes).toEqual(output('batchExact'));
    });

    it('awaits what the query needs before it runs, and a result callback that gives a promise', async () => {
        class WaitingQuery extends Query {
            awaited = 0;

            override async beforeExecution(): Promise<void> {
                this.awaited += 1;
            }
        }

        const later: IResultCallback = async (found: IRow[]) => await Promise.resolve(found.map((row) => `${String(row.name)}#${String(row.id)}`));
        const query = new WaitingQuery(connection).from(TABLE).orderBy('id').resultCallback(later);
        const all = await query.all<string>() as string[];
        const each: string[] = [];
        const batches: string[][] = [];

        expect(all.length).toBeGreaterThan(0);
        expect(await query.one<string>()).toBe(all[0]);

        for await (const row of query.each<string>()) {
            each.push(row);
        }

        for await (const batch of query.batch(2).resultCallback<string>(later)) {
            batches.push(batch as string[]);
        }

        expect(each).toEqual(all);
        expect(batches.flat()).toEqual(all);
        expect(await query.exists()).toBe(true);
        expect(query.awaited).toBe(5);
        expect(await query.count()).toBe(all.length);

        query.emulateExecution();

        expect(await query.all()).toEqual([]);
        expect(query.awaited).toBe(5);
    });
});

/**
 * A query without a connection builds a SQL: it cannot be run.
 */
describe('a query without a connection', () => {
    it('refuses to read', async () => {
        const query = new Query().from('user');

        expect(() => query.createCommand()).toThrow(LogicError);
        await expect(query.all()).rejects.toThrow(LogicError);
        await expect(query.count()).rejects.toThrow(LogicError);
        expect(await query.emulateExecution().all()).toEqual([]);
    });
});
