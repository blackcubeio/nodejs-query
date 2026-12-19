/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { phpJsonEncode } from '@blackcube/nodejs-php-compat';
import { appendList, isBound } from './bound-params';
import { Param } from './expression';
import type { ArrayValue, ColumnName, Expression, JsonValue } from './expression';
import { isExpression } from './is-expression';
import type { QueryBuilder } from './query-builder';
import { DataType } from './query.enums';
import type { IBoundParams, IExpression, IExpressionBuilder } from './query.interfaces';

/**
 * The prefix of the placeholder a `Param` built as an expression is bound under.
 */
const PARAM_VALUE_PREFIX = ':pv';

/**
 * Writes an `Expression` into a SQL: its SQL as it is, its parameters added to the bound ones — the port of
 * `Yiisoft\Db\Expression\ExpressionBuilder`.
 *
 * A parameter whose name is already bound is renamed `<name>_0`, `<name>_1`… and the SQL of the expression follows;
 * a parameter that is itself an expression is built in the place of its placeholder.
 */
export class ExpressionBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const source = expression as Expression;
        let sql = source.expression;

        if (Array.isArray(source.params) === true) {
            appendList(params, source.params as unknown[]);
        } else {
            const expressionParams: IBoundParams = { ...(source.params as IBoundParams) };

            if (Object.keys(expressionParams).length > 0) {
                const nonUniqueReplacements = this.appendParams(expressionParams, params);
                const expressionReplacements = this.buildParamExpressions(expressionParams, params);
                const replacements = this.mergeReplacements(nonUniqueReplacements, expressionReplacements);

                if (Object.keys(replacements).length > 0) {
                    sql = this.queryBuilder.replacePlaceholders(sql, replacements);
                }
            }
        }

        return sql;
    }

    /**
     * Add the parameters of the expression to the bound ones, a name already bound given a unique one.
     *
     * @returns the placeholders to rename in the SQL of the expression
     */
    protected appendParams(expressionParams: IBoundParams, params: IBoundParams): Record<string, string> {
        const nonUniqueParams: Array<[string, unknown]> = [];
        const replacements: Record<string, string> = {};

        for (const [name, value] of Object.entries(expressionParams)) {
            const paramName = name.charAt(0) === ':' ? name.slice(1) : name;

            if (isBound(params, paramName) === false && isBound(params, `:${paramName}`) === false) {
                params[name] = value;
            } else {
                nonUniqueParams.push([name, value]);
            }
        }

        for (const [name, value] of nonUniqueParams) {
            const paramName = name.charAt(0) === ':' ? name.slice(1) : name;
            let uniqueName = this.uniqueName(paramName, params);

            replacements[`:${paramName}`] = `:${uniqueName}`;

            if (name.charAt(0) === ':') {
                uniqueName = `:${uniqueName}`;
            }

            params[uniqueName] = value;
            expressionParams[uniqueName] = value;
            delete expressionParams[name];
        }

        return replacements;
    }

    /**
     * Build the parameters that are expressions themselves, and take them out of the bound ones.
     *
     * @returns the SQL to put in the place of their placeholders
     */
    protected buildParamExpressions(expressionParams: IBoundParams, params: IBoundParams): Record<string, string> {
        const replacements: Record<string, string> = {};

        for (const [name, value] of Object.entries(expressionParams)) {
            if (isExpression(value) === true && value instanceof Param === false) {
                const placeholder = name.charAt(0) !== ':' ? `:${name}` : name;

                replacements[placeholder] = this.queryBuilder.buildExpression(value as IExpression, params);
                delete params[name];
            }
        }

        return replacements;
    }

    /**
     * One set of replacements out of the renamed placeholders and the built ones: a renamed placeholder whose
     * parameter was built takes its SQL.
     */
    protected mergeReplacements(replacements: Record<string, string>, expressionReplacements: Record<string, string>): Record<string, string> {
        let merged: Record<string, string>;

        if (Object.keys(replacements).length === 0) {
            merged = expressionReplacements;
        } else if (Object.keys(expressionReplacements).length === 0) {
            merged = replacements;
        } else {
            const renamed = { ...replacements };
            const built = { ...expressionReplacements };

            for (const [name, value] of Object.entries(replacements)) {
                if (built[value] !== undefined) {
                    renamed[name] = built[value];
                    delete built[value];
                }
            }

            merged = { ...built, ...renamed };
        }

        return merged;
    }

    /**
     * A name no parameter is bound under, with or without its colon: `<name>_0`, `<name>_1`…
     */
    protected uniqueName(name: string, params: IBoundParams): string {
        let uniqueName = `${name}_0`;
        let index = 1;

        while (isBound(params, uniqueName) === true || isBound(params, `:${uniqueName}`) === true) {
            uniqueName = `${name}_${index}`;
            index += 1;
        }

        return uniqueName;
    }
}

/**
 * Writes a `Param` into a SQL: bound under `:pv0`, `:pv1`… — the port of
 * `Yiisoft\Db\Expression\Value\Builder\ParamBuilder`.
 */
export class ParamBuilder implements IExpressionBuilder {
    build(expression: IExpression, params: IBoundParams = {}): string {
        const count = Object.keys(params).length;
        let placeholder = `${PARAM_VALUE_PREFIX}${count}`;
        let additionalCount = 0;

        while (isBound(params, placeholder) === true) {
            placeholder = `${PARAM_VALUE_PREFIX}${count}_${additionalCount}`;
            additionalCount += 1;
        }

        params[placeholder] = expression;

        return placeholder;
    }
}

/**
 * Writes an `ArrayValue` into a SQL: a JSON array bound as a string — the port of
 * `Yiisoft\Db\Expression\Value\Builder\ArrayValueBuilder`.
 */
export class ArrayValueBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const value = (expression as ArrayValue).value;
        let sql: string;

        if (value === null) {
            sql = 'NULL';
        } else if (typeof value === 'string') {
            sql = this.queryBuilder.bindParam(new Param(value, DataType.STRING), params);
        } else {
            sql = this.queryBuilder.bindParam(new Param(phpJsonEncode(value), DataType.STRING), params);
        }

        return sql;
    }
}

/**
 * Writes a `JsonValue` into a SQL: a JSON bound as a string — the port of
 * `Yiisoft\Db\Expression\Value\Builder\JsonValueBuilder`. A string that already holds a JSON object or array is bound
 * as it is; an expression is built.
 */
export class JsonValueBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const value = (expression as JsonValue).value;
        let sql: string;

        if (value === null || value === undefined) {
            sql = 'NULL';
        } else if (typeof value === 'string' && this.isEncoded(value) === true) {
            sql = this.queryBuilder.bindParam(new Param(value, DataType.STRING), params);
        } else if (isExpression(value) === true) {
            sql = this.queryBuilder.buildExpression(value as IExpression, params);
        } else {
            sql = this.queryBuilder.bindParam(new Param(phpJsonEncode(value), DataType.STRING), params);
        }

        return sql;
    }

    /**
     * Whether a string already holds a JSON object or array.
     */
    protected isEncoded(value: string): boolean {
        const first = value.charAt(0);
        const last = value.charAt(value.length - 1);

        return value.length > 1 && ((first === '{' && last === '}') || (first === '[' && last === ']'));
    }
}

/**
 * Writes a `ColumnName` into a SQL: the name, quoted — the port of
 * `Yiisoft\Db\Expression\Value\Builder\ColumnNameBuilder`.
 */
export class ColumnNameBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression): string {
        return this.queryBuilder.getQuoter().quoteColumnName((expression as ColumnName).name);
    }
}
