/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

/**
 * The direction of a sort — the `SORT_ASC` and `SORT_DESC` of `orderBy()` in the PHP.
 */
export enum SortDirection {
    ASC = 'ASC',
    DESC = 'DESC',
}

/**
 * Where the wildcards of a `LIKE` go around its value (`Yiisoft\Db\QueryBuilder\Condition\LikeMode`): on both sides,
 * after, before, or nowhere when the value carries its own.
 */
export enum LikeMode {
    CONTAINS = 'contains',
    STARTS_WITH = 'starts-with',
    ENDS_WITH = 'ends-with',
    CUSTOM = 'custom',
}

/**
 * How the values of a `LIKE` given several are joined (`Yiisoft\Db\QueryBuilder\Condition\LikeConjunction`).
 */
export enum LikeConjunction {
    AND = 'AND',
    OR = 'OR',
}

/**
 * The joins, as they are written in the SQL (`Query.php`: `innerJoin`, `leftJoin`, `rightJoin`).
 */
export enum JoinType {
    INNER = 'INNER JOIN',
    LEFT = 'LEFT JOIN',
    RIGHT = 'RIGHT JOIN',
}

/**
 * The type a parameter is bound with (`Yiisoft\Db\Constant\DataType`, same values).
 */
export enum DataType {
    NULL = 0,
    INTEGER = 1,
    STRING = 2,
    LOB = 3,
    STMT = 4,
    BOOLEAN = 5,
}
