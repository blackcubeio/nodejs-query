/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { IIndexBy, IRow } from './query.interfaces';

/**
 * The rows of a statement, read one after the other — the role of `Yiisoft\Db\Query\DataReaderInterface`. The
 * statement is run when the reading starts, once; the driver gives all its rows together, as the buffered queries
 * of PDO do.
 *
 *     for await (const row of query.each()) { … }
 *     for await (const [key, row] of reader.indexBy('id').entries()) { … }
 */
export class DataReader<T = IRow> implements AsyncIterable<T> {
    private index: IIndexBy | null = null;

    private callback: ((row: IRow) => unknown) | null = null;

    private rows: Promise<IRow[]> | null = null;

    /**
     * @param source what runs the statement and gives its rows
     */
    constructor(private readonly source: () => Promise<IRow[]>) {
    }

    /**
     * The number of rows of the statement.
     */
    async count(): Promise<number> {
        return (await this.read()).length;
    }

    /**
     * The rows with their key: their position without an index, the value of the index column in a string, or what
     * the index function gives.
     */
    async *entries(): AsyncGenerator<[string | number, T]> {
        let position = 0;

        for (const row of await this.read()) {
            yield [this.key(row, position), (this.callback === null ? row : await this.callback(row)) as T];
            position += 1;
        }
    }

    /**
     * Set what the rows are indexed by: the name of a column, or what gives the key of a row.
     */
    indexBy(indexBy: IIndexBy | null): this {
        this.index = indexBy;

        return this;
    }

    /**
     * Set what turns each row into what the reader gives, in a promise when it reads the database itself.
     */
    resultCallback<R = T>(resultCallback: ((row: IRow) => R | Promise<R>) | null): DataReader<R> {
        this.callback = resultCallback;

        return this as unknown as DataReader<R>;
    }

    async *[Symbol.asyncIterator](): AsyncGenerator<T> {
        for await (const [, row] of this.entries()) {
            yield row;
        }
    }

    /**
     * The key of a row.
     */
    protected key(row: IRow, position: number): string | number {
        let key: string | number = position;

        if (typeof this.index === 'string') {
            key = String(row[this.index]);
        } else if (this.index !== null) {
            key = this.index(row);
        }

        return key;
    }

    /**
     * The rows of the statement, asked once.
     */
    protected async read(): Promise<IRow[]> {
        this.rows ??= this.source();

        return await this.rows;
    }
}
