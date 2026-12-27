/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { Connection } from '../src/connection';
import { NotSupportedError, QueryError } from '../src/query.errors';
import { closeByServer, dbDescribe, testConnection } from './support/database-helper';

const TABLE = '{{%nodeQueryEntries}}';

const INSERT = `INSERT INTO ${TABLE} ([[name]]) VALUES (:name)`;

/**
 * The transactions, on a real database: what is committed stays, what is rolled back leaves no row. The table is
 * dropped and created before each case.
 */
dbDescribe('transactions', () => {
    let connection: Connection;

    async function names(): Promise<unknown[]> {
        return await connection.createCommand(`SELECT [[name]] FROM ${TABLE} ORDER BY [[id]]`).queryColumn();
    }

    beforeAll(() => {
        connection = testConnection();
    });

    beforeEach(async () => {
        await connection.createCommand(`DROP TABLE IF EXISTS ${TABLE}`).execute();
        await connection.createCommand(`CREATE TABLE ${TABLE} ([[id]] INT NOT NULL AUTO_INCREMENT PRIMARY KEY, [[name]] VARCHAR(64) NOT NULL) ENGINE=InnoDB`).execute();
    });

    afterAll(async () => {
        await connection.createCommand(`DROP TABLE IF EXISTS ${TABLE}`).execute();
        await connection.close();
    });

    it('keeps what a committed transaction has written', async () => {
        const transaction = await connection.beginTransaction();

        expect(transaction.getLevel()).toBe(1);
        expect(transaction.isActive()).toBe(true);
        expect(connection.getTransaction()).toBe(transaction);

        await connection.createCommand(INSERT, { ':name': 'a' }).execute();
        await transaction.commit();

        expect(transaction.getLevel()).toBe(0);
        expect(transaction.isActive()).toBe(false);
        expect(connection.getTransaction()).toBeNull();
        expect(await names()).toEqual(['a']);
    });

    it('leaves no row of a transaction rolled back', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(INSERT, { ':name': 'a' }).execute();
        await connection.createCommand(INSERT, { ':name': 'b' }).execute();
        expect(await names()).toEqual(['a', 'b']);

        await transaction.rollBack();

        expect(transaction.isActive()).toBe(false);
        expect(await names()).toEqual([]);
    });

    it('nests a transaction in a savepoint, rolled back alone', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(INSERT, { ':name': 'outer' }).execute();

        const nested = await connection.beginTransaction();

        expect(nested).toBe(transaction);
        expect(transaction.getLevel()).toBe(2);

        await connection.createCommand(INSERT, { ':name': 'inner' }).execute();
        await nested.rollBack();

        expect(transaction.getLevel()).toBe(1);
        expect(transaction.isActive()).toBe(true);

        await transaction.commit();

        expect(await names()).toEqual(['outer']);
    });

    it('releases the savepoint of a nested transaction that is committed', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(INSERT, { ':name': 'outer' }).execute();
        await connection.beginTransaction();
        await connection.createCommand(INSERT, { ':name': 'inner' }).execute();
        await transaction.commit();

        expect(transaction.getLevel()).toBe(1);

        await transaction.rollBack();

        expect(await names()).toEqual([]);
    });

    it('refuses a nested transaction without savepoints', async () => {
        const transaction = await connection.beginTransaction();

        connection.setEnableSavepoint(false);

        try {
            await expect(connection.beginTransaction()).rejects.toThrow(NotSupportedError);
            await expect(connection.beginTransaction()).rejects.toThrow('Transaction not started: nested transaction not supported.');
        } finally {
            connection.setEnableSavepoint(true);
            await transaction.rollBack();
        }
    });

    it('refuses to commit when no transaction is open, and rolls nothing back', async () => {
        const transaction = connection.createTransaction();

        await expect(transaction.commit()).rejects.toThrow(QueryError);
        await expect(transaction.commit()).rejects.toThrow('Failed to commit transaction: transaction was inactive.');
        await expect(transaction.rollBack()).resolves.toBeUndefined();
    });

    it('commits what a callback writes, and gives what it returns', async () => {
        const result = await connection.transaction(async (db) => {
            await db.createCommand(INSERT, { ':name': 'a' }).execute();

            return 'done';
        });

        expect(result).toBe('done');
        expect(connection.getTransaction()).toBeNull();
        expect(await names()).toEqual(['a']);
    });

    it('rolls back what a callback has written when it throws, and lets its error go', async () => {
        const failing = connection.transaction(async (db) => {
            await db.createCommand(INSERT, { ':name': 'a' }).execute();

            throw new Error('stop');
        });

        await expect(failing).rejects.toThrow('stop');
        expect(connection.getTransaction()).toBeNull();
        expect(await names()).toEqual([]);
    });

    it('rolls back the callback of a nested transaction alone', async () => {
        await connection.transaction(async (db) => {
            await db.createCommand(INSERT, { ':name': 'outer' }).execute();

            try {
                await db.transaction(async (inner) => {
                    await inner.createCommand(INSERT, { ':name': 'inner' }).execute();

                    throw new Error('stop');
                });
            } catch (error: unknown) {
                expect((error as Error).message).toBe('stop');
            }
        });

        expect(await names()).toEqual(['outer']);
    });

    it('sets the isolation level of a transaction', async () => {
        const transaction = await connection.beginTransaction('READ COMMITTED');

        await connection.createCommand(INSERT, { ':name': 'a' }).execute();
        await transaction.commit();

        expect(await names()).toEqual(['a']);
        await expect(transaction.setIsolationLevel('READ COMMITTED')).rejects.toThrow('Failed to set isolation level: transaction was inactive.');
    });

    it('sees a transaction closed by a statement that commits by itself', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(`ALTER TABLE ${TABLE} ADD [[note]] VARCHAR(8) NULL`).execute();

        expect(transaction.isActive()).toBe(false);
        await expect(transaction.commit()).rejects.toThrow('Failed to commit transaction: transaction was inactive.');
    });

    it('refuses the statements of a transaction whose connection the server has closed, until it is rolled back', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(INSERT, { ':name': 'a' }).execute();
        await closeByServer(connection);

        expect(transaction.isActive()).toBe(false);
        expect(transaction.isConnectionLost()).toBe(true);
        await expect(connection.createCommand(INSERT, { ':name': 'b' }).execute()).rejects.toThrow(QueryError);
        await expect(connection.createCommand(INSERT, { ':name': 'b' }).execute()).rejects.toThrow('Connection lost: the server has rolled the transaction back.');
        await expect(connection.beginTransaction()).rejects.toThrow('Connection lost: the server has rolled the transaction back.');

        await transaction.rollBack();

        expect(transaction.isConnectionLost()).toBe(false);
        expect(transaction.getLevel()).toBe(0);
        expect(await names()).toEqual([]);
    });

    it('refuses to commit a transaction whose connection the server has closed', async () => {
        const transaction = await connection.beginTransaction();

        await connection.createCommand(INSERT, { ':name': 'a' }).execute();
        await closeByServer(connection);

        await expect(transaction.commit()).rejects.toThrow('Failed to commit transaction: the connection was lost.');
        expect(transaction.isConnectionLost()).toBe(false);
        expect(await names()).toEqual([]);
    });

    it('keeps the statements refused until every level of a lost transaction is rolled back', async () => {
        const transaction = await connection.beginTransaction();

        await connection.beginTransaction();
        await connection.createCommand(INSERT, { ':name': 'inner' }).execute();
        await closeByServer(connection);
        await transaction.rollBack();

        expect(transaction.getLevel()).toBe(1);
        await expect(connection.createCommand(INSERT, { ':name': 'outer' }).execute()).rejects.toThrow(QueryError);

        await transaction.rollBack();

        expect(await names()).toEqual([]);
    });

    it('lets the error go when the server closes the connection in a callback, and writes nothing', async () => {
        const failing = connection.transaction(async (db) => {
            await db.createCommand(INSERT, { ':name': 'a' }).execute();
            await closeByServer(connection);
            await db.createCommand(INSERT, { ':name': 'b' }).execute();
        });

        await expect(failing).rejects.toThrow('Connection lost: the server has rolled the transaction back.');
        expect(connection.getTransaction()).toBeNull();
        expect(await names()).toEqual([]);

        await connection.transaction(async (db) => {
            await db.createCommand(INSERT, { ':name': 'c' }).execute();
        });

        expect(await names()).toEqual(['c']);
    });
});
