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

/**
 * The abstract type of a column, whatever the server calls it (`Yiisoft\Db\Constant\ColumnType`, same values): an
 * `int(11)` and a `mediumint(9)` are both `INTEGER`.
 */
export enum ColumnType {
    BOOLEAN = 'boolean',
    BIT = 'bit',
    TINYINT = 'tinyint',
    SMALLINT = 'smallint',
    INTEGER = 'integer',
    BIGINT = 'bigint',
    FLOAT = 'float',
    DOUBLE = 'double',
    DECIMAL = 'decimal',
    MONEY = 'money',
    CHAR = 'char',
    STRING = 'string',
    TEXT = 'text',
    BINARY = 'binary',
    UUID = 'uuid',
    TIMESTAMP = 'timestamp',
    DATETIME = 'datetime',
    DATETIMETZ = 'datetimetz',
    TIME = 'time',
    TIMETZ = 'timetz',
    DATE = 'date',
    ARRAY = 'array',
    STRUCTURED = 'structured',
    JSON = 'json',
    ENUM = 'enum',
}
