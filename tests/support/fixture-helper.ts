/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesPath = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * A JSON file of `tests/support/fixtures`: what the PHP returns, measured there and replayed here.
 */
export async function fixture<T>(name: string): Promise<T> {
    return JSON.parse((await readFile(join(fixturesPath, name))).toString()) as T;
}
