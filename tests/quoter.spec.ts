/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isDeepStrictEqual } from 'node:util';
import { isExpression } from '../src/is-expression';
import { InvalidArgumentError } from '../src/query.errors';
import { EXPRESSION } from '../src/query.interfaces';
import type { IExpression } from '../src/query.interfaces';
import { Quoter } from '../src/quoter';
import { fixture } from './support/fixture-helper';

interface IMeasuredCall {
    method: string;
    prefix: string;
    args: unknown[];
    output?: unknown;
    error?: { class: string; message: string };
}

interface IExpressionMark {
    $expression: string;
}

/**
 * An expression of the tests: the mark, and a SQL to tell one from another.
 */
class TestExpression implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(readonly expression: string) {
    }
}

function isExpressionMark(value: unknown): value is IExpressionMark {
    return typeof value === 'object' && value !== null && typeof (value as Partial<IExpressionMark>).$expression === 'string';
}

/**
 * The tables of a measured `cleanUpTableNames` call: a `{ $expression: sql }` of the fixture stands for an expression.
 */
function tableNames(measured: unknown): unknown {
    const revive = (value: unknown): unknown => isExpressionMark(value) === true ? new TestExpression((value as IExpressionMark).$expression) : value;

    return Array.isArray(measured) === true
        ? (measured as unknown[]).map(revive)
        : Object.fromEntries(Object.entries(measured as Record<string, unknown>).map(([alias, value]) => [alias, revive(value)]));
}

/**
 * What the port gives for a measured call, in the shape of the fixture: `{ output }` or `{ error }`.
 */
function outcome(call: IMeasuredCall): { output?: unknown; error?: string } {
    const quoter = new Quoter(call.prefix);
    let result: { output?: unknown; error?: string };

    try {
        if (call.method === 'cleanUpTableNames') {
            const cleaned = quoter.cleanUpTableNames(tableNames(call.args[0]) as Record<string, string | IExpression>);
            result = {
                output: [...cleaned.entries()].map(([alias, tableName]) => {
                    return [alias, tableName instanceof TestExpression ? { $expression: tableName.expression } : tableName];
                }),
            };
        } else {
            const method = (quoter as unknown as Record<string, (...args: unknown[]) => unknown>)[call.method];
            result = { output: method.apply(quoter, call.args) };
        }
    } catch (error: unknown) {
        if (error instanceof InvalidArgumentError === false) {
            throw error;
        }
        result = { error: (error as InvalidArgumentError).message };
    }

    return result;
}

/**
 * The quoter against the PHP: every call of `php-quoter.json` was passed to `Yiisoft\Db\Mysql\Quoter` (yiisoft/db
 * 2.1.0, yiisoft/db-mysql 2.0.0, PHP 8.5) and gives the same here.
 */
describe('Quoter', () => {
    let measured: IMeasuredCall[];

    beforeAll(async () => {
        measured = await fixture<IMeasuredCall[]>('php-quoter.json');
    });

    it('gives what the PHP gives for every measured call', () => {
        const gaps = measured
            .filter((call) => {
                const expected = call.error === undefined ? { output: call.output } : { error: call.error.message };

                return isDeepStrictEqual(outcome(call), expected) === false;
            })
            .map((call) => `${call.method}(${JSON.stringify(call.args)}) with prefix "${call.prefix}"`);

        expect(measured.length).toBe(322);
        expect(gaps).toEqual([]);
    });

    it('quotes a column name', () => {
        const quoter = new Quoter();

        expect(quoter.quoteColumnName('title')).toBe('`title`');
        expect(quoter.quoteColumnName('user.title')).toBe('`user`.`title`');
        expect(quoter.quoteColumnName('user.*')).toBe('`user`.*');
        expect(quoter.quoteColumnName('COUNT(*)')).toBe('COUNT(*)');
        expect(quoter.quoteColumnName('[[title]]')).toBe('[[title]]');
        expect(quoter.quoteColumnName('user.{{x}}')).toBe('{{x}}');
    });

    it('leaves an empty column name, a star and a quoted name as they are', () => {
        const quoter = new Quoter();

        expect(quoter.quoteSimpleColumnName('')).toBe('');
        expect(quoter.quoteSimpleColumnName('*')).toBe('*');
        expect(quoter.quoteSimpleColumnName('`title`')).toBe('`title`');
        expect(quoter.quoteSimpleColumnName('title')).toBe('`title`');
    });

    it('quotes a table name, the last two parts of a dotted name', () => {
        const quoter = new Quoter();

        expect(quoter.quoteTableName('user')).toBe('`user`');
        expect(quoter.quoteTableName('db.user')).toBe('`db`.`user`');
        expect(quoter.quoteTableName('srv.db.user')).toBe('`db`.`user`');
        expect(quoter.quoteTableName('(select 1)')).toBe('(select 1)');
        expect(quoter.quoteTableName('{{%user}}')).toBe('{{%user}}');
        expect(quoter.getTableNameParts('`db`.`user`')).toEqual({ schemaName: 'db', name: 'user' });
        expect(quoter.getTableNameParts('user')).toEqual({ name: 'user' });
    });

    it('turns the notation of a SQL into quoted names, the prefix in place of the percent', () => {
        const quoter = new Quoter('bc_');

        expect(quoter.quoteSql('{{%testModels}}.[[title]] = :qp0')).toBe('`bc_testModels`.`title` = :qp0');
        expect(quoter.quoteSql('{{user}}.[[my col]]')).toBe('`user`.`my col`');
        expect(quoter.getRawTableName('{{%t}}')).toBe('bc_t');
        expect(quoter.getRawTableName('user')).toBe('user');

        quoter.setTablePrefix('x_');

        expect(quoter.quoteSql('{{%t}}')).toBe('`x_t`');
        expect(quoter.getRawTableName('{{%t}}')).toBe('x_t');
    });

    it('writes a string as a MySQL literal', () => {
        const quoter = new Quoter();

        expect(quoter.quoteValue('plain')).toBe('\'plain\'');
        expect(quoter.quoteValue('it\'s')).toBe('\'it\\\'s\'');
        expect(quoter.quoteValue('nul\x00byte')).toBe('\'nul\\0byte\'');
        expect(quoter.quoteValue('sub\x1achar')).toBe('\'sub\\Zchar\'');
        expect(quoter.quoteValue('back\\slash')).toBe('\'back\\\\slash\'');
    });

    it('reads the bare name of a column', () => {
        const quoter = new Quoter();

        expect(quoter.ensureColumnName('user.[[title]]')).toBe('title');
        expect(quoter.ensureColumnName('user.title')).toBe('title');
        expect(quoter.ensureNameQuoted('`user`')).toBe('{{user}}');
        expect(quoter.ensureNameQuoted('{{%user}}')).toBe('{{%user}}');
    });

    it('cleans the tables of a from, an expression kept under its alias', () => {
        const quoter = new Quoter();
        const expression = new TestExpression('(SELECT 1)');

        expect([...quoter.cleanUpTableNames(['user u', 'post AS p', '{{%tag}}']).entries()]).toEqual([
            ['{{u}}', '{{user}}'],
            ['{{p}}', '{{post}}'],
            ['{{%tag}}', '{{%tag}}'],
        ]);
        expect(quoter.cleanUpTableNames({ e: expression }).get('{{e}}')).toBe(expression);
        expect(isExpression(expression)).toBe(true);
        expect(isExpression({ e: 1 })).toBe(false);
        expect(() => quoter.cleanUpTableNames([expression])).toThrow(InvalidArgumentError);
    });
});
