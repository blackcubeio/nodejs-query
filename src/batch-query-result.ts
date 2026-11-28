/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { IKeyedList } from './keyed-list';
import type { Query } from './query';
import type { IIndexBy, IResultCallback, IRow } from './query.interfaces';

/**
 * The rows of a query, read by batches — the port of `Yiisoft\Db\Query\BatchQueryResult`.
 *
 *     for await (const rows of query.batch(100)) { … }
 *
 * A batch is a list of rows; with an index it is the rows by key. The result callback takes the rows of a batch
 * together.
 */
export class BatchQueryResult<T = IRow> implements AsyncIterable<T[] | IKeyedList<T>> {
    private size = 100;

    private index: IIndexBy | null = null;

    private callback: IResultCallback | null = null;

    constructor(private readonly query: Query) {
    }

    /**
     * Set the number of rows of a batch.
     */
    batchSize(value: number): this {
        this.size = value;

        return this;
    }

    getBatchSize(): number {
        return this.size;
    }

    getQuery(): Query {
        return this.query;
    }

    /**
     * Set what the rows of a batch are indexed by: the name of a column, or what gives the key of a row.
     */
    indexBy(indexBy: IIndexBy | null): this {
        this.index = indexBy;

        return this;
    }

    /**
     * Set what turns the rows of a batch into what the batch gives.
     */
    resultCallback<R = T>(resultCallback: IResultCallback | null): BatchQueryResult<R> {
        this.callback = resultCallback;

        return this as unknown as BatchQueryResult<R>;
    }

    async *[Symbol.asyncIterator](): AsyncGenerator<T[] | IKeyedList<T>> {
        if (this.size > 0) {
            await this.query.beforeExecution();

            const reader = this.query.createCommand().query().indexBy(this.index);
            let batch: Array<[string | number, IRow]> = [];

            for await (const entry of reader.entries()) {
                batch.push(entry);

                if (batch.length >= this.size) {
                    yield await this.fetched(batch);
                    batch = [];
                }
            }

            if (batch.length > 0) {
                yield await this.fetched(batch);
            }
        }
    }

    /**
     * The rows of a batch as the batch gives them: through the result callback, in a list, or by key with an index.
     */
    protected async fetched(batch: Array<[string | number, IRow]>): Promise<T[] | IKeyedList<T>> {
        const rows = batch.map(([, row]) => row);
        const results = (this.callback === null ? rows : await this.callback(rows)) as T[];

        return this.index === null ? results : new Map(batch.map(([key], position) => [key, results[position]]));
    }
}
