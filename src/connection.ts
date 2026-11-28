/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpTruthy, phpInteger, phpNumber } from '@blackcube/php-js-toolkit';
import { createConnection } from 'mysql2/promise';
import type { Connection as DriverConnection, FieldPacket, ResultSetHeader } from 'mysql2/promise';
import { ColumnFactory } from './column-factory';
import { Command } from './command';
import type { Param } from './expression';
import { QueryBuilder } from './query-builder';
import { DataType } from './query.enums';
import { LogicError, QueryError } from './query.errors';
import type { IConnectionOptions, IParams, IStatementResult } from './query.interfaces';
import { Quoter } from './quoter';
import { Schema } from './schema';
import { ServerInfo } from './server-info';
import { SqlParser } from './sql-parser';
import type { TableSchema } from './table-schema';
import { Transaction } from './transaction';

/**
 * The flag of the server status that tells a transaction is open.
 */
const SERVER_STATUS_IN_TRANSACTION = 1;

/**
 * The client flags of the driver. Without `FOUND_ROWS` an `UPDATE` counts the rows it changes, as PDO does, where
 * the driver counts the rows it matches.
 */
const CLIENT_FLAGS = ['-FOUND_ROWS'];

/**
 * What the driver leaves as the server writes it, for the columns of the schema to convert as the PHP does: a date
 * (the driver would read it in the local time zone), a JSON (the driver would decode it), and an integer beyond 2^53
 * (the driver would round it; it comes in a string).
 */
const DRIVER_OPTIONS = {
    dateStrings: true,
    jsonStrings: true,
    supportBigNumbers: true,
};

/**
 * A connection to a MySQL or MariaDB server — the port of `Yiisoft\Db\Mysql\Connection`. It opens at its first
 * statement, gives the commands, the query builder, the quoter and the schema of the server, and holds the
 * transaction.
 *
 *     const connection = new Connection({ url: 'mysql://login:password@127.0.0.1:3306/blackcube' });
 *     const rows = await connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 }).queryAll();
 *     await connection.close();
 *
 * It is one connection to the server, as the PDO of the PHP: its statements run one after the other, and a
 * transaction holds for all of them. What is proper to MySQL — the driver, the `?` of its statements — stays in this
 * class.
 */
export class Connection {
    private driver: DriverConnection | null = null;

    private currentTransaction: Transaction | null = null;

    private columnFactory: ColumnFactory | null = null;

    private queryBuilder: QueryBuilder | null = null;

    private quoter: Quoter | null = null;

    private schema: Schema | null = null;

    private serverInfo: ServerInfo | null = null;

    private tablePrefix: string;

    private isSavepointUsed = true;

    private isTransactionOpen = false;

    private lastInsertId = '0';

    constructor(private readonly options: IConnectionOptions) {
        this.tablePrefix = options.tablePrefix ?? '';
    }

    /**
     * Open a transaction, or a level of the one that is open: a savepoint.
     *
     * @param isolationLevel `READ COMMITTED`, `REPEATABLE READ`… for the transaction to open
     */
    async beginTransaction(isolationLevel: string | null = null): Promise<Transaction> {
        await this.open();
        this.currentTransaction = this.getTransaction() ?? this.createTransaction();
        await this.currentTransaction.begin(isolationLevel);

        return this.currentTransaction;
    }

    /**
     * Close the connection. It opens again at the next statement.
     */
    async close(): Promise<void> {
        if (this.driver !== null) {
            const driver = this.driver;

            this.driver = null;
            this.currentTransaction = null;
            this.isTransactionOpen = false;

            try {
                await driver.end();
            } catch (error: unknown) {
                driver.destroy();
            }
        }
    }

    /**
     * Commit the transaction of the server. A `Transaction` calls it for its first level.
     */
    async commitTransaction(): Promise<void> {
        await (await this.activeDriver()).commit();
        this.isTransactionOpen = false;
    }

    /**
     * A command on this connection.
     *
     * @param sql its SQL, in the `{{%table}}` and `[[column]]` notation or not
     * @param params its parameters, by name
     */
    createCommand(sql: string | null = null, params: IParams = {}): Command {
        const command = new Command(this);

        if (sql !== null) {
            command.setSql(sql);
        }

        return command.bindValues(params);
    }

    createTransaction(): Transaction {
        return new Transaction(this);
    }

    /**
     * What creates the columns of the schema, from the types of the server.
     */
    getColumnFactory(): ColumnFactory {
        this.columnFactory ??= new ColumnFactory();

        return this.columnFactory;
    }

    /**
     * The identifier the last `INSERT` of the connection has generated, `'0'` when it has generated none.
     *
     * @throws LogicError when the connection is not open
     */
    getLastInsertId(): string {
        if (this.driver === null) {
            throw new LogicError('DB Connection is not active.');
        }

        return this.lastInsertId;
    }

    getQueryBuilder(): QueryBuilder {
        this.queryBuilder ??= new QueryBuilder(this.getQuoter());

        return this.queryBuilder;
    }

    getQuoter(): Quoter {
        this.quoter ??= new Quoter(this.tablePrefix);

        return this.quoter;
    }

    /**
     * The schema of the tables of the server, read once and kept.
     */
    getSchema(): Schema {
        this.schema ??= new Schema(this);

        return this.schema;
    }

    /**
     * What the server tells of itself: its version, the time zone of the session.
     */
    getServerInfo(): ServerInfo {
        this.serverInfo ??= new ServerInfo(this);

        return this.serverInfo;
    }

    getTablePrefix(): string {
        return this.tablePrefix;
    }

    /**
     * The schema of a table, `null` when the table does not exist.
     *
     * @param name the table, in the `{{%table}}` notation or not
     * @param refresh ask the server again
     */
    async getTableSchema(name: string, refresh = false): Promise<TableSchema | null> {
        return await this.getSchema().getTableSchema(name, refresh);
    }

    /**
     * The transaction of the connection, when one is open.
     */
    getTransaction(): Transaction | null {
        return this.currentTransaction !== null && this.currentTransaction.isActive() === true ? this.currentTransaction : null;
    }

    /**
     * Whether the connection is open.
     */
    isActive(): boolean {
        return this.driver !== null;
    }

    /**
     * Whether a transaction opened in another one makes a savepoint. Without savepoints it is refused.
     */
    isSavepointEnabled(): boolean {
        return this.isSavepointUsed;
    }

    /**
     * Whether the server has a transaction open on this connection. A statement that commits by itself — a
     * `CREATE TABLE` — closes it.
     */
    isInTransaction(): boolean {
        return this.isTransactionOpen;
    }

    /**
     * Open the connection. A statement opens it by itself.
     *
     * @throws QueryError when the server cannot be reached
     */
    async open(): Promise<void> {
        if (this.driver === null) {
            try {
                this.driver = await createConnection({ uri: this.options.url, flags: CLIENT_FLAGS, ...DRIVER_OPTIONS });
            } catch (error: unknown) {
                throw new QueryError(error instanceof Error ? error.message : String(error), { cause: error });
            }
        }
    }

    /**
     * Roll back the transaction of the server. A `Transaction` calls it for its first level.
     */
    async rollBackTransaction(): Promise<void> {
        await (await this.activeDriver()).rollback();
        this.isTransactionOpen = false;
    }

    /**
     * Send a statement to the server and give what it returns. The `:name` of the SQL become the `?` of MySQL, out
     * of the quoted strings and of the comments, each one with the value bound under its name.
     *
     * @param params the bound parameters, by name, or in a list for a SQL written with `?`
     * @throws QueryError when a parameter is bound and the SQL does not hold its name
     */
    async send(sql: string, params: Record<string, Param> = {}): Promise<IStatementResult> {
        const [statement, values] = this.positional(sql, params);
        const driver = await this.activeDriver();
        const [result, fields] = values.length === 0
            ? await driver.query(statement)
            : await driver.execute(statement, values as never[]);
        const isRead = Array.isArray(result) === true;
        const header = isRead === true ? null : result as ResultSetHeader;

        if (header !== null) {
            this.lastInsertId = String(header.insertId);
            this.isTransactionOpen = (header.serverStatus & SERVER_STATUS_IN_TRANSACTION) === SERVER_STATUS_IN_TRANSACTION;
        }

        return {
            rows: isRead === true ? (result as Array<Record<string, unknown>>).map((row) => ({ ...row })) : [],
            columns: isRead === true ? (fields as FieldPacket[]).map((field) => field.name) : [],
            affectedRows: header === null ? (result as unknown[]).length : header.affectedRows,
        };
    }

    setEnableSavepoint(value: boolean): void {
        this.isSavepointUsed = value;
    }

    setTablePrefix(value: string): void {
        this.tablePrefix = value;
        this.getQuoter().setTablePrefix(value);
    }

    /**
     * Open the transaction of the server. A `Transaction` calls it for its first level.
     */
    async startTransaction(): Promise<void> {
        await (await this.activeDriver()).beginTransaction();
        this.isTransactionOpen = true;
    }

    /**
     * Run a callback in a transaction: committed when the callback ends, rolled back when it throws — the error
     * goes on to the caller. In a transaction that is already open, the callback runs in a savepoint.
     *
     * @returns what the callback returns
     */
    async transaction<T>(callback: (connection: Connection) => Promise<T> | T, isolationLevel: string | null = null): Promise<T> {
        const transaction = await this.beginTransaction(isolationLevel);
        const level = transaction.getLevel();
        let result: T;

        try {
            result = await callback(this);

            if (transaction.isActive() === true && transaction.getLevel() === level) {
                await transaction.commit();
            }
        } catch (error: unknown) {
            await this.rollBackTransactionOnLevel(transaction, level);

            throw error;
        }

        return result;
    }

    /**
     * The driver, the connection open.
     */
    protected async activeDriver(): Promise<DriverConnection> {
        await this.open();

        return this.driver as DriverConnection;
    }

    /**
     * A bound parameter as the driver takes it, by its type.
     */
    protected driverValue(param: Param): unknown {
        const value = param.value;
        let driverValue: unknown;

        if (param.type === DataType.NULL || value === null || value === undefined) {
            driverValue = null;
        } else if (param.type === DataType.BOOLEAN) {
            driverValue = isPhpTruthy(value);
        } else if (param.type === DataType.INTEGER) {
            const digits = phpInteger(value);

            driverValue = Number.isSafeInteger(Number(digits)) === true ? Number(digits) : BigInt(digits);
        } else if (value instanceof Uint8Array) {
            driverValue = Buffer.from(value);
        } else if (param.type === DataType.LOB) {
            driverValue = Buffer.from(String(value));
        } else if (typeof value === 'number') {
            driverValue = phpNumber(value);
        } else if (typeof value === 'boolean') {
            driverValue = value === true ? '1' : '';
        } else if (typeof value === 'string' || value instanceof Date) {
            driverValue = value;
        } else {
            driverValue = String(value);
        }

        return driverValue;
    }

    /**
     * A SQL as MySQL takes it, with the values of its `?` in their order.
     *
     * @throws QueryError when a parameter is bound and the SQL does not hold its name
     */
    protected positional(sql: string, params: Record<string, Param>): [sql: string, values: unknown[]] {
        const names = Object.keys(params);
        const isList = names.every((name, index) => name === String(index));
        const values: unknown[] = [];
        let statement = sql;

        if (isList === true) {
            values.push(...names.map((name) => this.driverValue(params[name])));
        } else {
            const bound = new Map(names.map((name) => [name.charAt(0) === ':' ? name : `:${name}`, params[name]]));
            const used = new Set<string>();
            const parser = new SqlParser(sql);
            let offset = 0;
            let found = parser.getNextPlaceholder();

            while (found !== null) {
                const param = bound.get(found.placeholder);

                if (param !== undefined) {
                    const start = found.position + offset;

                    statement = `${statement.slice(0, start)}?${statement.slice(start + found.placeholder.length)}`;
                    offset += 1 - found.placeholder.length;
                    values.push(this.driverValue(param));
                    used.add(found.placeholder);
                }

                found = parser.getNextPlaceholder();
            }

            if (used.size !== bound.size) {
                throw new QueryError('Invalid parameter number: number of bound variables does not match number of tokens');
            }
        }

        return [statement, values];
    }

    /**
     * Roll a transaction back when it is still at the level a callback was given, and keep the error of the
     * callback: an error of the rollback is left aside.
     */
    protected async rollBackTransactionOnLevel(transaction: Transaction, level: number): Promise<void> {
        if (transaction.isActive() === true && transaction.getLevel() === level) {
            try {
                await transaction.rollBack();
            } catch (error: unknown) {
                // the error of the callback is the one its caller has to see
            }
        }
    }
}
