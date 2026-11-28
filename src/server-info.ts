/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { Connection } from './connection';

/**
 * What the server tells of itself: its version, and the time zone of the session — the port of
 * `Yiisoft\Db\Mysql\ServerInfo`. Both are asked once and kept.
 */
export class ServerInfo {
    private timezone: string | null = null;

    private version: string | null = null;

    constructor(protected readonly db: Connection) {
    }

    /**
     * The time zone of the session, as an offset from UTC: `+02:00`. The server writes a `TIMESTAMP` in it.
     *
     * @param refresh ask the server again, after a `SET time_zone`
     */
    async getTimezone(refresh = false): Promise<string> {
        if (this.timezone === null || refresh === true) {
            const timezone = await this.db.createCommand('SELECT LPAD(TIME_FORMAT(TIMEDIFF(NOW(), UTC_TIMESTAMP), \'%H:%i\'), 6, \'+\')').queryScalar();

            this.timezone = String(timezone);
        }

        return this.timezone;
    }

    /**
     * The version of the server: `8.0.36`, `11.4.2-MariaDB`.
     */
    async getVersion(): Promise<string> {
        if (this.version === null) {
            this.version = String(await this.db.createCommand('SELECT VERSION()').queryScalar());
        }

        return this.version;
    }
}
