/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

/**
 * The error of a database operation — the role of `Yiisoft\Db\Exception\Exception`. The error of the driver, when
 * there is one, is the `cause`. Catching `QueryError` catches every error of the package.
 */
export class QueryError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'QueryError';
    }
}

/**
 * What the package does not build or run: an expression without a builder, a feature MySQL does not have
 * (`Yiisoft\Db\Exception\NotSupportedException`).
 */
export class NotSupportedError extends QueryError {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'NotSupportedError';
    }
}

/**
 * An argument a method cannot take: a condition with a missing operand, an unknown operator form
 * (`InvalidArgumentException` in the PHP).
 */
export class InvalidArgumentError extends QueryError {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'InvalidArgumentError';
    }
}

/**
 * A call that does not suit the state of its object: `where()` on a query that already has a condition
 * (`LogicException` in the PHP).
 */
export class LogicError extends QueryError {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'LogicError';
    }
}
