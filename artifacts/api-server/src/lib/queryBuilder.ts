import type { ReportField, ReportFilter, ReportFormula, ReportJoin, ReportTableConfig } from "@workspace/db";

export interface ReportDefinition {
  tables: ReportTableConfig[];
  joins: ReportJoin[];
  fields: ReportField[];
  formulas: ReportFormula[];
  filters: ReportFilter[];
  sortBy?: string | null;
  sortDir?: string | null;
  limitRows?: number | null;
}

const ALLOWED_JOIN_TYPES = new Set(["INNER", "LEFT", "RIGHT", "FULL"]);
const ALLOWED_SORT_DIRS = new Set(["ASC", "DESC"]);
const ALLOWED_AGGREGATIONS = new Set(["SUM", "COUNT", "AVG", "MIN", "MAX"]);

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Strict: table aliases and column names used in JOIN / WHERE — no spaces */
function validateIdent(alias: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) {
    throw new Error(`Invalid identifier: ${alias}`);
  }
  return alias;
}

/** Relaxed: display aliases used only inside AS "…" — allow spaces & common chars */
function validateDisplayAlias(alias: string): string {
  if (!/^[a-zA-Z0-9_][\w\s\-()/%.]*$/.test(alias)) {
    throw new Error(`Invalid display alias: ${alias}`);
  }
  return alias;
}

function validateTableName(name: string): string {
  // Allow schema.table or just table
  const parts = name.split(".");
  if (parts.length > 2) throw new Error(`Invalid table name: ${name}`);
  for (const part of parts) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part)) {
      throw new Error(`Invalid table name part: ${part}`);
    }
  }
  return name;
}

export function buildReportSQL(def: ReportDefinition, limit?: number, offset?: number): string {
  const { tables, joins, fields, formulas, filters, sortBy, sortDir, limitRows } = def;

  if (!tables.length) throw new Error("At least one table is required");
  if (!fields.length && !formulas.length) throw new Error("At least one field or formula is required");

  // Validate and build FROM clause
  const primaryTable = tables[0];
  validateTableName(primaryTable.tableName);
  validateIdent(primaryTable.alias);

  const schemaPrefix = primaryTable.schemaName ? `${quoteIdent(primaryTable.schemaName)}.` : "";
  let fromClause = `${schemaPrefix}${quoteIdent(primaryTable.tableName)} AS ${quoteIdent(primaryTable.alias)}`;

  // Build JOIN clauses
  const joinClauses: string[] = [];
  for (const join of joins) {
    const joinTable = tables.find((t) => t.alias === join.toAlias);
    if (!joinTable) throw new Error(`Join table alias not found: ${join.toAlias}`);

    const jt = join.joinType.toUpperCase();
    if (!ALLOWED_JOIN_TYPES.has(jt)) throw new Error(`Invalid join type: ${join.joinType}`);

    validateIdent(join.fromAlias);
    validateIdent(join.toAlias);
    validateIdent(join.fromColumn);
    validateIdent(join.toColumn);
    validateTableName(joinTable.tableName);
    validateIdent(joinTable.alias);

    const jSchemaPrefix = joinTable.schemaName ? `${quoteIdent(joinTable.schemaName)}.` : "";
    joinClauses.push(
      `${jt} JOIN ${jSchemaPrefix}${quoteIdent(joinTable.tableName)} AS ${quoteIdent(join.toAlias)} ON ${quoteIdent(join.fromAlias)}.${quoteIdent(join.fromColumn)} = ${quoteIdent(join.toAlias)}.${quoteIdent(join.toColumn)}`
    );
  }

  // Build SELECT columns
  const selectCols: string[] = [];
  for (const field of fields) {
    if (field.visible === false) continue;
    validateIdent(field.tableAlias);
    validateIdent(field.columnName);
    validateDisplayAlias(field.alias);

    const colRef = `${quoteIdent(field.tableAlias)}.${quoteIdent(field.columnName)}`;

    if (field.aggregation) {
      const agg = field.aggregation.toUpperCase();
      if (!ALLOWED_AGGREGATIONS.has(agg)) throw new Error(`Invalid aggregation: ${field.aggregation}`);
      selectCols.push(`${agg}(${colRef}) AS ${quoteIdent(field.alias)}`);
    } else {
      selectCols.push(`${colRef} AS ${quoteIdent(field.alias)}`);
    }
  }

  // Add formula columns (expressions are user-defined — sanitize aggressively)
  for (const formula of formulas) {
    // Only allow safe characters in expressions
    const safeExpr = formula.expression.replace(/[^a-zA-Z0-9_\s+\-*/.(),'"<>=!%]/g, "");
    const alias = validateDisplayAlias(formula.alias || formula.name.replace(/\s+/g, "_"));
    selectCols.push(`(${safeExpr}) AS ${quoteIdent(alias)}`);
  }

  if (!selectCols.length) throw new Error("No visible columns selected");

  // Build WHERE clause
  const whereParts: string[] = [];
  const ALLOWED_OPS = new Set(["=", "!=", ">", "<", ">=", "<=", "LIKE", "IN", "IS NULL", "IS NOT NULL"]);

  for (const filter of filters) {
    validateIdent(filter.tableAlias);
    validateIdent(filter.columnName);

    if (!ALLOWED_OPS.has(filter.operator)) throw new Error(`Invalid operator: ${filter.operator}`);

    const colRef = `${quoteIdent(filter.tableAlias)}.${quoteIdent(filter.columnName)}`;

    if (filter.operator === "IS NULL" || filter.operator === "IS NOT NULL") {
      whereParts.push(`${colRef} ${filter.operator}`);
    } else if (filter.operator === "IN") {
      // Parse comma-separated values safely
      const vals = (filter.value || "")
        .split(",")
        .map((v: string) => `'${v.trim().replace(/'/g, "''")}'`)
        .join(", ");
      whereParts.push(`${colRef} IN (${vals})`);
    } else {
      const safeVal = (filter.value || "").replace(/'/g, "''");
      whereParts.push(`${colRef} ${filter.operator} '${safeVal}'`);
    }
  }

  // Detect if aggregation is used → need GROUP BY
  const hasAggregation = fields.some((f) => f.aggregation);
  const groupByCols = hasAggregation
    ? fields
        .filter((f) => !f.aggregation && f.visible !== false)
        .map((f) => `${quoteIdent(f.tableAlias)}.${quoteIdent(f.columnName)}`)
    : [];

  // Build ORDER BY
  let orderBy = "";
  if (sortBy) {
    const safeSort = sortBy.replace(/[^a-zA-Z0-9_."]/g, "");
    const dir = sortDir && ALLOWED_SORT_DIRS.has(sortDir.toUpperCase()) ? sortDir.toUpperCase() : "ASC";
    orderBy = `ORDER BY ${safeSort} ${dir}`;
  }

  // Build LIMIT
  const effectiveLimit = limit ?? limitRows ?? 1000;
  const effectiveOffset = offset ?? 0;

  const parts = [
    `SELECT ${selectCols.join(", ")}`,
    `FROM ${fromClause}`,
    ...joinClauses,
    whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "",
    groupByCols.length ? `GROUP BY ${groupByCols.join(", ")}` : "",
    orderBy,
    `LIMIT ${effectiveLimit}`,
    effectiveOffset > 0 ? `OFFSET ${effectiveOffset}` : "",
  ].filter(Boolean);

  return parts.join("\n");
}
