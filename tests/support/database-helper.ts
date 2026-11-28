/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { Connection } from '../../src/connection';

/**
 * Whether the suite has a test database: `DB_URL`, read from `.env` (see `.env.example`).
 */
export const hasDatabase = (process.env.DB_URL ?? '') !== '';

/**
 * The cases that read and write a real database; skipped without one.
 */
export const dbDescribe = hasDatabase === true ? describe : describe.skip;

/**
 * A connection to the test database. The suite drops and creates its own tables in it, under names of its own.
 */
export function testConnection(): Connection {
    return new Connection({ url: process.env.DB_URL as string, tablePrefix: process.env.DB_TABLE_PREFIX ?? '' });
}
