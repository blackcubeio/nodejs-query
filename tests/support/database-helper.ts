/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { Connection } from '../../src/connection';
import type { Param } from '../../src/expression';
import type { IStatementResult } from '../../src/query.interfaces';

/**
 * Whether the suite has a test database: `DB_URL`, read from `.env` (see `.env.example`).
 */
export const hasDatabase = (process.env.DB_URL ?? '') !== '';

/**
 * The cases that read and write a real database; skipped without one.
 */
export const dbDescribe = hasDatabase === true ? describe : describe.skip;

/**
 * A connection that counts the statements it sends to the server: a case checks with it that nothing was sent.
 */
export class TestConnection extends Connection {
    private sent = 0;

    /**
     * The number of statements sent since the connection was created.
     */
    getStatementCount(): number {
        return this.sent;
    }

    override async send(sql: string, params: Record<string, Param> = {}): Promise<IStatementResult> {
        this.sent += 1;

        return await super.send(sql, params);
    }
}

/**
 * A connection to the test database. The suite drops and creates its own tables in it, under names of its own.
 */
export function testConnection(): TestConnection {
    return new TestConnection({ url: process.env.DB_URL as string, tablePrefix: process.env.DB_TABLE_PREFIX ?? '' });
}
