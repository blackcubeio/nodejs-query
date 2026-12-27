/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { Connection } from './connection';
import { NotSupportedError, QueryError } from './query.errors';

/**
 * The transaction of a connection — the port of `Yiisoft\Db\Driver\Pdo\AbstractPdoTransaction`. Its first level is
 * the transaction of the server; a transaction begun in another one is a savepoint, `LEVEL1`, `LEVEL2`…
 *
 *     const transaction = await connection.beginTransaction();
 *     try {
 *         await connection.createCommand(sql, params).execute();
 *         await transaction.commit();
 *     } catch (error: unknown) {
 *         await transaction.rollBack();
 *         throw error;
 *     }
 */
export class Transaction {
    private level = 0;

    private isLost = false;

    constructor(protected readonly db: Connection) {
    }

    /**
     * Begin the transaction, or one more level of it.
     *
     * @param isolationLevel for the first level: `READ COMMITTED`, `REPEATABLE READ`…
     * @throws NotSupportedError for a level in a transaction when the connection uses no savepoint
     */
    async begin(isolationLevel: string | null = null): Promise<void> {
        await this.db.open();

        if (this.level === 0) {
            if (isolationLevel !== null) {
                await this.setTransactionIsolationLevel(isolationLevel);
            }

            await this.db.startTransaction();
            this.level = 1;
        } else {
            if (this.db.isSavepointEnabled() === false) {
                throw new NotSupportedError('Transaction not started: nested transaction not supported.');
            }

            await this.createSavepoint(`LEVEL${this.level}`);
            this.level += 1;
        }
    }

    /**
     * Commit the level: the transaction of the server for the first one, its savepoint released for the others.
     *
     * @throws QueryError when no transaction is open
     */
    async commit(): Promise<void> {
        if (this.isLost === true) {
            this.closeLostLevel();

            throw new QueryError('Failed to commit transaction: the connection was lost.');
        }

        if (this.isActive() === false) {
            throw new QueryError('Failed to commit transaction: transaction was inactive.');
        }

        this.level -= 1;

        if (this.level === 0) {
            await this.db.commitTransaction();
        } else if (this.db.isSavepointEnabled() === true) {
            await this.releaseSavepoint(`LEVEL${this.level}`);
        }
    }

    /**
     * The connection tells that the server has closed it while the transaction was open: the server has rolled the
     * transaction back, and the connection refuses its statements until every level is rolled back.
     */
    connectionLost(): void {
        this.isLost = true;
    }

    async createSavepoint(name: string): Promise<void> {
        await this.db.createCommand(`SAVEPOINT ${name}`).execute();
    }

    /**
     * The levels that are open: `0` without a transaction, `1` in one, more in its savepoints.
     */
    getLevel(): number {
        return this.level;
    }

    /**
     * Whether the transaction is open, on the server too.
     */
    isActive(): boolean {
        return this.level > 0 && this.db.isActive() === true && this.db.isInTransaction() === true;
    }

    /**
     * Whether the server has closed the connection while the transaction was open, and a level is still to roll
     * back.
     */
    isConnectionLost(): boolean {
        return this.isLost;
    }

    async releaseSavepoint(name: string): Promise<void> {
        await this.db.createCommand(`RELEASE SAVEPOINT ${name}`).execute();
    }

    /**
     * Roll the level back: the transaction of the server for the first one, back to its savepoint for the others.
     * Without an open transaction it does nothing. On a lost connection there is nothing left to roll back on the
     * server: the level is closed.
     */
    async rollBack(): Promise<void> {
        if (this.isLost === true) {
            this.closeLostLevel();
        } else if (this.isActive() === true) {
            this.level -= 1;

            if (this.level === 0) {
                await this.db.rollBackTransaction();
            } else if (this.db.isSavepointEnabled() === true) {
                await this.rollBackSavepoint(`LEVEL${this.level}`);
            }
        }
    }

    async rollBackSavepoint(name: string): Promise<void> {
        await this.db.createCommand(`ROLLBACK TO SAVEPOINT ${name}`).execute();
    }

    /**
     * Set the isolation level of the open transaction.
     *
     * @throws QueryError when no transaction is open
     */
    async setIsolationLevel(level: string): Promise<void> {
        if (this.isActive() === false) {
            throw new QueryError('Failed to set isolation level: transaction was inactive.');
        }

        await this.setTransactionIsolationLevel(level);
    }

    /**
     * Close a level of a transaction whose connection was lost. With the last one the connection opens again.
     */
    protected closeLostLevel(): void {
        this.level -= 1;

        if (this.level === 0) {
            this.isLost = false;
        }
    }

    protected async setTransactionIsolationLevel(level: string): Promise<void> {
        await this.db.createCommand(`SET TRANSACTION ISOLATION LEVEL ${level}`).execute();
    }
}
