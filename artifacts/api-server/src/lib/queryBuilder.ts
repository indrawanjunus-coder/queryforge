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

export interface DateFilterParams {
  tableAlias?: string;
  columnName?: string;
  filterType?: string;   // 'range' | 'month-year'
  dateFrom?: string;     // YYYY-MM-DD
  dateTo?: string;       // YYYY-MM-DD
  dateMonth?: number;    // 1-12
  dateYear?: number;
}

export interface RuntimeFilterValue {
  id?: string;
  tableAlias: string;
  columnName: string;
  filterKind: 'field' | 'date-range' | 'month-year';
  operator?: string;   // for 'field' kind
  value?: string;      // for 'field' kind
  dateFrom?: string;   // for 'date-range'
  dateTo?: string;     // for 'date-range'
  dateMonth?: number;  // for 'month-year'
  dateYear?: number;   // for 'month-year'
}

const ALLOWED_JOIN_TYPES   = new Set(["INNER", "LEFT", "RIGHT", "FULL"]);
const ALLOWED_SORT_DIRS    = new Set(["ASC", "DESC"]);
const ALLOWED_AGGREGATIONS = new Set(["SUM", "COUNT", "AVG", "MIN", "MAX"]);

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Strict: table aliases and column names used in JOIN / WHERE — no spaces */
function validateIdent(alias: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw new Error(`Invalid identifier: ${alias}`);
  return alias;
}

/** Relaxed: display aliases used only inside AS "…" — allow spaces & common chars */
function validateDisplayAlias(alias: string): string {
  if (!/^[a-zA-Z0-9_][\w\s\-()/%.]*$/.test(alias)) throw new Error(`Invalid display alias: ${alias}`);
  return alias;
}

function validateTableName(name: string): string {
  const parts = name.split(".");
  if (parts.length > 2) throw new Error(`Invalid table name: ${name}`);
  for (const part of parts) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part)) throw new Error(`Invalid table name part: ${part}`);
  }
  return name;
}

export function buildReportSQL(
  def: ReportDefinition,
  limit?: number,
  offset?: number,
  dateFilter?: DateFilterParams,
  runtimeFilterValues?: RuntimeFilterValue[]
): string {
  const { tables, joins, fields, formulas, filters, sortBy, sortDir, limitRows } = def;

  if (!tables.length) throw new Error("At least one table is required");
  if (!fields.length && !formulas.length) throw new Error("At least one field or formula is required");

  // FROM clause
  const primaryTable = tables[0];
  validateTableName(primaryTable.tableName);
  validateIdent(primaryTable.alias);
  const schemaPrefix = primaryTable.schemaName ? `${quoteIdent(primaryTable.schemaName)}.` : "";
  let fromClause = `${schemaPrefix}${quoteIdent(primaryTable.tableName)} AS ${quoteIdent(primaryTable.alias)}`;

  // JOIN clauses
  const joinClauses: string[] = [];
  for (const join of joins) {
    const joinTable = tables.find(t => t.alias === join.toAlias);
    if (!joinTable) throw new Error(`Join table alias not found: ${join.toAlias}`);
    const jt = join.joinType.toUpperCase();
    if (!ALLOWED_JOIN_TYPES.has(jt)) throw new Error(`Invalid join type: ${join.joinType}`);
    validateIdent(join.fromAlias); validateIdent(join.toAlias);
    validateIdent(join.fromColumn); validateIdent(join.toColumn);
    validateTableName(joinTable.tableName); validateIdent(joinTable.alias);
    const jSchema = joinTable.schemaName ? `${quoteIdent(joinTable.schemaName)}.` : "";
    joinClauses.push(
      `${jt} JOIN ${jSchema}${quoteIdent(joinTable.tableName)} AS ${quoteIdent(join.toAlias)} ON ${quoteIdent(join.fromAlias)}.${quoteIdent(join.fromColumn)} = ${quoteIdent(join.toAlias)}.${quoteIdent(join.toColumn)}`
    );
  }

  // SELECT columns
  const selectCols: string[] = [];
  for (const field of fields) {
    if (field.visible === false) continue;
    validateIdent(field.tableAlias); validateIdent(field.columnName);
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
  for (const formula of formulas) {
    const safeExpr = formula.expression.replace(/[^a-zA-Z0-9_\s+\-*/.(),'"<>=!%]/g, "");
    const alias = validateDisplayAlias(formula.alias || formula.name.replace(/\s+/g, "_"));
    selectCols.push(`(${safeExpr}) AS ${quoteIdent(alias)}`);
  }
  if (!selectCols.length) throw new Error("No visible columns selected");

  // WHERE clause
  const whereParts: string[] = [];
  const ALLOWED_OPS = new Set(["=", "!=", ">", "<", ">=", "<=", "LIKE", "IN", "IS NULL", "IS NOT NULL"]);

  for (const filter of filters) {
    validateIdent(filter.tableAlias); validateIdent(filter.columnName);
    if (!ALLOWED_OPS.has(filter.operator)) throw new Error(`Invalid operator: ${filter.operator}`);
    const colRef = `${quoteIdent(filter.tableAlias)}.${quoteIdent(filter.columnName)}`;
    if (filter.operator === "IS NULL" || filter.operator === "IS NOT NULL") {
      whereParts.push(`${colRef} ${filter.operator}`);
    } else if (filter.operator === "IN") {
      const vals = (filter.value || "").split(",").map((v: string) => `'${v.trim().replace(/'/g, "''")}'`).join(", ");
      whereParts.push(`${colRef} IN (${vals})`);
    } else {
      const safeVal = (filter.value || "").replace(/'/g, "''");
      whereParts.push(`${colRef} ${filter.operator} '${safeVal}'`);
    }
  }

  // Runtime filter values (user-provided at run time, configured per-report)
  if (runtimeFilterValues?.length) {
    for (const rfv of runtimeFilterValues) {
      if (!rfv.tableAlias || !rfv.columnName) continue;
      try {
        validateIdent(rfv.tableAlias); validateIdent(rfv.columnName);
      } catch { continue; }
      const colRef = `${quoteIdent(rfv.tableAlias)}.${quoteIdent(rfv.columnName)}`;

      if (rfv.filterKind === 'field') {
        const op = rfv.operator ?? '=';
        if (!ALLOWED_OPS.has(op)) continue;
        if (rfv.value === undefined || rfv.value === null || rfv.value === '') continue;
        if (op === 'IN') {
          const vals = rfv.value.split(',').map((v: string) => `'${v.trim().replace(/'/g, "''")}'`).join(', ');
          whereParts.push(`${colRef} IN (${vals})`);
        } else {
          const safeVal = rfv.value.replace(/'/g, "''");
          whereParts.push(`${colRef} ${op} '${safeVal}'`);
        }
      } else if (rfv.filterKind === 'date-range') {
        if (rfv.dateFrom) whereParts.push(`${colRef} >= '${rfv.dateFrom.replace(/[^0-9-]/g, "")}'`);
        if (rfv.dateTo)   whereParts.push(`${colRef} <= '${rfv.dateTo.replace(/[^0-9-]/g, "")} 23:59:59'`);
      } else if (rfv.filterKind === 'month-year') {
        if (rfv.dateYear)  whereParts.push(`EXTRACT(YEAR  FROM ${colRef}) = ${Number(rfv.dateYear)}`);
        if (rfv.dateMonth) whereParts.push(`EXTRACT(MONTH FROM ${colRef}) = ${Number(rfv.dateMonth)}`);
      }
    }
  }

  // Runtime date filter (legacy single date filter)
  if (dateFilter?.tableAlias && dateFilter?.columnName) {
    validateIdent(dateFilter.tableAlias); validateIdent(dateFilter.columnName);
    const colRef = `${quoteIdent(dateFilter.tableAlias)}.${quoteIdent(dateFilter.columnName)}`;

    if (dateFilter.filterType === "range") {
      if (dateFilter.dateFrom) whereParts.push(`${colRef} >= '${dateFilter.dateFrom.replace(/'/g, "")}'`);
      if (dateFilter.dateTo)   whereParts.push(`${colRef} <= '${dateFilter.dateTo.replace(/'/g, "")} 23:59:59'`);
    } else if (dateFilter.filterType === "month-year") {
      if (dateFilter.dateYear)  whereParts.push(`EXTRACT(YEAR  FROM ${colRef}) = ${Number(dateFilter.dateYear)}`);
      if (dateFilter.dateMonth) whereParts.push(`EXTRACT(MONTH FROM ${colRef}) = ${Number(dateFilter.dateMonth)}`);
    }
  }

  // GROUP BY (when aggregation used)
  const hasAggregation = fields.some(f => f.aggregation);
  const groupByCols = hasAggregation
    ? fields.filter(f => !f.aggregation && f.visible !== false)
        .map(f => `${quoteIdent(f.tableAlias)}.${quoteIdent(f.columnName)}`)
    : [];

  // ORDER BY
  let orderBy = "";
  if (sortBy) {
    const safeSort = sortBy.replace(/[^a-zA-Z0-9_."]/g, "");
    const dir = sortDir && ALLOWED_SORT_DIRS.has(sortDir.toUpperCase()) ? sortDir.toUpperCase() : "ASC";
    orderBy = `ORDER BY ${safeSort} ${dir}`;
  }

  const effectiveLimit  = limit  ?? limitRows ?? 1000;
  const effectiveOffset = offset ?? 0;

  const parts = [
    `SELECT ${selectCols.join(", ")}`,
    `FROM ${fromClause}`,
    ...joinClauses,
    ...(whereParts.length ? [`WHERE ${whereParts.join(" AND ")}`] : []),
    ...(groupByCols.length ? [`GROUP BY ${groupByCols.join(", ")}`] : []),
    ...(orderBy ? [orderBy] : []),
    `LIMIT ${effectiveLimit} OFFSET ${effectiveOffset}`,
  ];

  return parts.join("\n");
}
