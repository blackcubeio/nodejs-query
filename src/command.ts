/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpInteger } from '@blackcube/php-js-toolkit';
import type { Connection } from './connection';
import { Param } from './expression';
import type { QueryBuilder } from './query-builder';
import { DataType } from './query.enums';
import { QueryError } from './query.errors';
import type { IBoundParams, ICondition, IParams, IStatementResult } from './query.interfaces';

/**
 * A SQL statement and its parameters, run on a connection — the port of `Yiisoft\Db\Command\AbstractCommand` and of
 * the MySQL command.
 *
 *     const command = connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 });
 *     const row = await command.queryOne();
 *     command.getRawSql();     // SELECT * FROM `contents` WHERE `id` = 12
 *
 * The SQL is written with `:name` placeholders; a value is bound with the type of what it is — a boolean, an
 * integer, `null`, bytes, a string for anything else.
 */
export class Command {
    protected params: Record<string, Param> = {};

    private sql = '';

    constructor(protected readonly db: Connection) {
    }

    /**
     * Bind a value under a name, with a type or the one of what it is.
     */
    bindValue(name: string | number, value: unknown, dataType: DataType | null = null): this {
        this.params[String(name)] = new Param(value, dataType ?? this.getDataType(value));

        return this;
    }

    /**
     * Bind values by name. A `Param` is bound with its own type.
     */
    bindValues(values: IParams): this {
        for (const [name, value] of Object.entries(values)) {
            this.params[name] = value instanceof Param ? value : new Param(value, this.getDataType(value));
        }

        return this;
    }

    /**
     * Set the command to delete the rows of a table a condition gives, all of them without a condition.
     */
    delete(table: string, condition: ICondition = '', params: IParams = {}): this {
        const bound: IBoundParams = { ...params };
        const sql = this.getQueryBuilder().delete(table, condition, bound);

        return this.setSql(sql).bindValues(bound);
    }

    /**
     * Run the statement.
     *
     * @returns the rows it has changed, inserted or deleted; the rows it gives for a `SELECT`; `0` without a SQL
     * @throws QueryError when the server refuses it
     */
    async execute(): Promise<number> {
        let count = 0;

        if (this.sql !== '') {
            count = (await this.queryInternal()).affectedRows;
        }

        return count;
    }

    /**
     * The bound parameters by name: their values, or the `Param` they are bound as.
     */
    getParams(asValues = true): Record<string, unknown> {
        let params: Record<string, unknown> = this.params;

        if (asValues === true) {
            params = Object.fromEntries(Object.entries(this.params).map(([name, param]) => [name, param.value]));
        }

        return params;
    }

    /**
     * The SQL with every parameter written in the place of its placeholder: what the server is asked, in one
     * string. It is the same from one call to the next for the same SQL and the same parameters.
     */
    getRawSql(): string {
        const names = Object.keys(this.params);
        let rawSql = this.sql;

        if (names.length > 0) {
            const queryBuilder = this.getQueryBuilder();
            const literals = Object.fromEntries(names.map((name) => [name, queryBuilder.prepareParam(this.params[name])]));

            if (literals['0'] === undefined) {
                rawSql = queryBuilder.replacePlaceholders(this.sql, literals);
            } else {
                rawSql = this.sql.split('?').map((part, index) => `${part}${literals[String(index)] ?? ''}`).join('');
            }
        }

        return rawSql;
    }

    getSql(): string {
        return this.sql;
    }

    /**
     * Run the statement and give all its rows.
     */
    async queryAll(): Promise<Array<Record<string, unknown>>> {
        return (await this.queryInternal()).rows;
    }

    /**
     * Run the statement and give the first column of its rows.
     */
    async queryColumn(): Promise<unknown[]> {
        const result = await this.queryInternal();
        const [column] = result.columns;

        return result.rows.map((row) => row[column]);
    }

    /**
     * Run the statement and give its first row, `null` when it gives none.
     */
    async queryOne(): Promise<Record<string, unknown> | null> {
        const [row] = (await this.queryInternal()).rows;

        return row ?? null;
    }

    /**
     * Run the statement and give the first column of its first row: `null` when the column is `NULL`, `false` when
     * the statement gives no row.
     */
    async queryScalar(): Promise<unknown> {
        const result = await this.queryInternal();
        const [row] = result.rows;

        return row === undefined ? false : row[result.columns[0]] ?? null;
    }

    /**
     * Set the SQL of the command as it is written, the parameters bound so far dropped.
     */
    setRawSql(sql: string): this {
        if (sql !== this.sql) {
            this.reset();
            this.sql = sql;
        }

        return this;
    }

    /**
     * Set the SQL of the command, its `{{%table}}` and `[[column]]` quoted, the parameters bound so far dropped.
     */
    setSql(sql: string): this {
        this.reset();
        this.sql = this.getQueryBuilder().getQuoter().quoteSql(sql);

        return this;
    }

    /**
     * The type a value is bound with: the one of a boolean, of an integer, of `null`, of bytes; a string for
     * anything else, a float too.
     */
    protected getDataType(value: unknown): DataType {
        let dataType = DataType.STRING;

        if (typeof value === 'boolean') {
            dataType = DataType.BOOLEAN;
        } else if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            dataType = DataType.INTEGER;
        } else if (value === null || value === undefined) {
            dataType = DataType.NULL;
        } else if (value instanceof Uint8Array) {
            dataType = DataType.LOB;
        }

        return dataType;
    }

    protected getQueryBuilder(): QueryBuilder {
        return this.db.getQueryBuilder();
    }

    /**
     * Send the statement to the server. An error of the server is raised with the SQL that was run.
     *
     * @throws QueryError
     */
    protected async queryInternal(): Promise<IStatementResult> {
        let result: IStatementResult;

        try {
            result = await this.db.send(this.sql, this.params);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);

            throw new QueryError(`${message}\nThe SQL being executed was: ${this.getRawSql()}`, { cause: error });
        }

        return result;
    }

    protected reset(): void {
        this.sql = '';
        this.params = {};
    }
}
