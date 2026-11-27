/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

export { isExpression } from './is-expression';
export {
    JoinType,
    LikeConjunction,
    LikeMode,
    SortDirection,
} from './query.enums';
export {
    InvalidArgumentError,
    NotSupportedError,
    QueryError,
} from './query.errors';
export {
    EXPRESSION,
    type ICondition,
    type IConnectionOptions,
    type IExpression,
    type IHashCondition,
    type IOperatorCondition,
    type IParams,
    type ITableNameParts,
} from './query.interfaces';
export { Quoter } from './quoter';
