/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isDeepStrictEqual } from 'node:util';
import { Expression, Param } from '../src/expression';
import { QueryBuilder } from '../src/query-builder';
import { DataType } from '../src/query.enums';
import { NotSupportedError } from '../src/query.errors';
import { EXPRESSION } from '../src/query.interfaces';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../src/query.interfaces';
import { Quoter } from '../src/quoter';
import { SqlParser } from '../src/sql-parser';
import { fixture } from './support/fixture-helper';

interface IMeasuredCall {
    call: string;
    value?: unknown;
    params?: unknown;
    type?: number;
    sql?: string;
    replacements?: Record<string, string> | string[];
    output?: unknown;
}

type Mark = Record<string, unknown>;

/**
 * A value of the fixture, its marks turned into what they stand for: `{ $param: [value, type] }` a `Param`,
 * `{ $expression: [sql, params] }` an `Expression`, `{ $bytes: hex }` bytes.
 */
function decode(value: unknown): unknown {
    let decoded = value;

    if (Array.isArray(value) === true) {
        decoded = (value as unknown[]).map(decode);
    } else if (typeof value === 'object' && value !== null) {
        const mark = value as Mark;

        if (Array.isArray(mark.$param) === true) {
            const [paramValue, type] = mark.$param as [unknown, DataType];
            decoded = new Param(decode(paramValue), type);
        } else if (Array.isArray(mark.$expression) === true) {
            const [sql, params] = mark.$expression as [string, Record<string, unknown> | unknown[]];
            decoded = new Expression(sql, decode(params) as Record<string, unknown> | unknown[]);
        } else if (typeof mark.$bytes === 'string') {
            decoded = Buffer.from(mark.$bytes, 'hex');
        } else {
            decoded = Object.fromEntries(Object.entries(mark).map(([key, member]) => [key, decode(member)]));
        }
    }

    return decoded;
}

/**
 * A value the port returns, its objects turned back into marks.
 */
function encode(value: unknown): unknown {
    let encoded = value;

    if (value instanceof Param) {
        encoded = { $param: [encode(value.value), value.type] };
    } else if (value instanceof Expression) {
        encoded = { $expression: [value.expression, encode(value.params)] };
    } else if (Array.isArray(value) === true) {
        encoded = (value as unknown[]).map(encode);
    } else if (typeof value === 'object' && value !== null) {
        encoded = Object.fromEntries(Object.entries(value).map(([key, member]) => [key, encode(member)]));
    }

    return encoded;
}

/**
 * Parameters by name, a list held under its indexes: the shape the port binds them in.
 */
function bound(params: unknown): IBoundParams {
    return Array.isArray(params) === true ? { ...(params as unknown[]) } : { ...(params as IBoundParams) };
}

/**
 * What the port gives for a measured call, in the shape of the fixture.
 */
function outcome(call: IMeasuredCall, queryBuilder: QueryBuilder): unknown {
    const params = bound(decode(call.params ?? {}));
    let output: unknown = null;

    if (call.call === 'buildValue') {
        const sql = queryBuilder.buildValue(decode(call.value), params);
        output = { sql, params: encode(params) };
    } else if (call.call === 'buildExpression') {
        const sql = queryBuilder.buildExpression(decode(call.value) as IExpression, params);
        output = { sql, params: encode(params) };
    } else if (call.call === 'prepareValue') {
        output = queryBuilder.prepareValue(decode(call.value));
    } else if (call.call === 'prepareParam') {
        output = queryBuilder.prepareParam(new Param(decode(call.value), call.type as DataType));
    } else if (call.call === 'replacePlaceholders') {
        output = queryBuilder.replacePlaceholders(call.sql as string, call.replacements as Record<string, string>);
    } else if (call.call === 'placeholders') {
        const sql = call.sql as string;
        const parser = new SqlParser(sql);
        const placeholders: Array<[string, number]> = [];
        let found = parser.getNextPlaceholder();

        while (found !== null) {
            placeholders.push([found.placeholder, Buffer.byteLength(sql.slice(0, found.position))]);
            found = parser.getNextPlaceholder();
        }
        output = placeholders;
    }

    return output;
}

/**
 * What the PHP gave for a measured call; its bound parameters by name, as the port holds them.
 */
function expected(call: IMeasuredCall): unknown {
    let output = call.output;

    if (call.call === 'buildValue' || call.call === 'buildExpression') {
        const built = call.output as { sql: string; params: unknown };
        output = { sql: built.sql, params: bound(built.params) };
    }

    return output;
}

/**
 * An expression of the tests, unknown to the query builder until a builder is registered for it.
 */
class Now implements IExpression {
    readonly [EXPRESSION] = true;
}

class NowBuilder implements IExpressionBuilder {
    build(): string {
        return 'NOW()';
    }
}

/**
 * Values, parameters and expressions against the PHP: every call of `php-expression.json` was passed to the MySQL
 * query builder of yiisoft/db (2.1.0, db-mysql 2.0.0, PHP 8.5) and gives the same here. The positions of the
 * placeholders are counted in bytes there, in characters here.
 */
describe('expressions, values and parameters', () => {
    let measured: IMeasuredCall[];
    let queryBuilder: QueryBuilder;

    beforeAll(async () => {
        measured = await fixture<IMeasuredCall[]>('php-expression.json');
    });

    beforeEach(() => {
        queryBuilder = new QueryBuilder(new Quoter());
    });

    it('gives what the PHP gives for every measured call', () => {
        const gaps = measured
            .filter((call) => isDeepStrictEqual(outcome(call, queryBuilder), expected(call)) === false)
            .map((call) => `${call.call}: ${JSON.stringify(call.value ?? call.sql)} ${JSON.stringify(call.params ?? call.replacements ?? call.type ?? '')}`);

        expect(measured.length).toBe(724);
        expect(gaps).toEqual([]);
    });

    it('binds the strings alone, under :qp0, :qp1…', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildValue('x', params)).toBe(':qp0');
        expect(queryBuilder.buildValue('y', params)).toBe(':qp1');
        expect(queryBuilder.buildValue(12, params)).toBe('12');
        expect(queryBuilder.buildValue(1 / 3, params)).toBe('0.33333333333333');
        expect(queryBuilder.buildValue(true, params)).toBe('TRUE');
        expect(queryBuilder.buildValue(null, params)).toBe('NULL');
        expect(Object.keys(params)).toEqual([':qp0', ':qp1']);
        expect(params[':qp0']).toEqual(new Param('x', DataType.STRING));
    });

    it('names a parameter past a name that is taken', () => {
        const params: IBoundParams = { ':qp1': 'taken' };

        expect(queryBuilder.bindParam('x', params)).toBe(':qp1_0');
    });

    it('renames a parameter of an expression whose name is bound, in its SQL too', () => {
        const params: IBoundParams = { ':a': 0 };
        const expression = new Expression('a = :a AND b = :ab AND c = \':a\'', { ':a': 1, ':ab': 2 });

        expect(queryBuilder.buildExpression(expression, params)).toBe('a = :a_0 AND b = :ab AND c = \':a\'');
        expect(params).toEqual({ ':a': 0, ':ab': 2, ':a_0': 1 });
    });

    it('builds a parameter that is an expression in the place of its placeholder', () => {
        const params: IBoundParams = {};
        const expression = new Expression('a = :a AND b = :b', { ':a': new Expression('LOWER(:n)', { ':n': 'x' }), ':b': 2 });

        expect(queryBuilder.buildExpression(expression, params)).toBe('a = LOWER(:n) AND b = :b');
        expect(params).toEqual({ ':b': 2, ':n': 'x' });
    });

    it('leaves a placeholder written in a literal as it is', () => {
        const sql = 'a = :qp0 AND b = \':qp0\' AND c = :qp1';

        expect(queryBuilder.replacePlaceholders(sql, { ':qp0': '\'x\'', ':qp1': '2' })).toBe('a = \'x\' AND b = \':qp0\' AND c = 2');
        expect(queryBuilder.prepareValue(new Expression('a = :a', { ':a': 'it\'s' }))).toBe('a = \'it\\\'s\'');
    });

    it('ends its reading at a comment that is not closed', () => {
        const parser = new SqlParser('a /* :a');

        expect(parser.getNextPlaceholder()).toBeNull();
    });

    it('refuses an expression without a builder, and builds it once one is registered', () => {
        expect(() => queryBuilder.buildExpression(new Now())).toThrow(NotSupportedError);
        expect(() => queryBuilder.buildExpression(new Now())).toThrow('Expression of class Now can not be built in QueryBuilder');

        queryBuilder.setExpressionBuilders(new Map([[Now, NowBuilder]]));

        expect(queryBuilder.buildExpression(new Now())).toBe('NOW()');
        expect(queryBuilder.buildValue(new Now(), {})).toBe('NOW()');
    });
});
