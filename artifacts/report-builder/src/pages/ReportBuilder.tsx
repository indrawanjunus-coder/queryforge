import React, { useState, useEffect, useRef } from 'react';
import { useRoute, useLocation } from 'wouter';
import { 
  useGetReport, 
  useCreateReport, 
  useUpdateReport, 
  useListDbTables, 
  useGetTableColumns,
  ReportInput,
  ReportJoinJoinType,
  ReportFieldAggregation,
  ReportFilterOperator
} from '@workspace/api-client-react';
import { 
  ArrowRight, ArrowLeft, Save, Plus, Trash2, Database,
  Table as TableIcon, Columns, Filter, Sigma, Hash, Link as LinkIcon,
  SlidersHorizontal, Calendar, CalendarRange, AlignLeft, ToggleLeft,
  Wand2, Code2, ChevronDown, ChevronUp, AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';

export default function ReportBuilder() {
  const [matchEdit, params] = useRoute('/reports/:id/edit');
  const [matchNew] = useRoute('/reports/new');
  const [, setLocation] = useLocation();
  const id = matchEdit ? Number(params?.id) : null;
  const isEdit = !!id;

  const { data: report, isLoading: isReportLoading } = useGetReport(id!, {
    query: { enabled: isEdit, queryKey: ['getReport', id] }
  });

  const { data: allTables } = useListDbTables();
  const createReport = useCreateReport();
  const updateReport = useUpdateReport();

  const [step, setStep] = useState(1);
  const totalSteps = 7;

  // Builder State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTables, setSelectedTables] = useState<{tableName: string, alias: string}[]>([]);
  const [fields, setFields] = useState<any[]>([]);
  const [joins, setJoins] = useState<any[]>([]);
  const [formulas, setFormulas] = useState<any[]>([]);
  const [filters, setFilters] = useState<any[]>([]);
  const [runtimeFilters, setRuntimeFilters] = useState<any[]>([]);
  const [sortBy, setSortBy] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<any>(null);
  const [limit, setLimit] = useState<number | null>(100);

  const initialized = useRef(false);
  useEffect(() => {
    if (isEdit && report && !initialized.current) {
      setName(report.name);
      setDescription(report.description || '');
      setSelectedTables(report.tables || []);
      setFields(report.fields || []);
      setJoins(report.joins || []);
      setFormulas(report.formulas || []);
      setFilters(report.filters || []);
      setRuntimeFilters((report as any).runtimeFilters || []);
      setSortBy(report.sortBy || null);
      setSortDir(report.sortDir || null);
      setLimit(report.limitRows || null);
      initialized.current = true;
    }
  }, [isEdit, report]);

  const handleSave = () => {
    const payload: ReportInput = {
      name,
      description,
      tables: selectedTables,
      fields,
      joins,
      formulas,
      filters,
      runtimeFilters,
      sortBy,
      sortDir,
      limitRows: limit
    } as any;

    if (isEdit) {
      updateReport.mutate({ id: id!, data: payload }, {
        onSuccess: (data) => {
          toast.success('Report updated successfully');
          setLocation(`/reports/${data.id}/run`);
        },
        onError: () => toast.error('Failed to update report')
      });
    } else {
      createReport.mutate({ data: payload }, {
        onSuccess: (data) => {
          toast.success('Report created successfully');
          setLocation(`/reports/${data.id}/run`);
        },
        onError: () => toast.error('Failed to create report')
      });
    }
  };

  const isStepValid = () => {
    if (step === 1) return selectedTables.length > 0;
    if (step === 2) return fields.length > 0;
    if (step === 7) return name.trim().length > 0;
    return true;
  };

  const renderStepNav = () => (
    <div className="flex items-center gap-1.5 text-sm font-bold mb-8 overflow-x-auto pb-4 shrink-0">
      {[
        { num: 1, label: 'Tables', icon: Database },
        { num: 2, label: 'Fields', icon: Columns },
        { num: 3, label: 'Joins', icon: LinkIcon },
        { num: 4, label: 'Custom Fields', icon: Sigma },
        { num: 5, label: 'Filters', icon: Filter },
        { num: 6, label: 'Runtime Filters', icon: SlidersHorizontal },
        { num: 7, label: 'Review', icon: Save }
      ].map((s, idx) => (
        <React.Fragment key={s.num}>
          <button 
            onClick={() => {
              if (s.num < step || isStepValid()) setStep(s.num);
            }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg whitespace-nowrap transition-all duration-300 ${step === s.num ? 'bg-primary text-primary-foreground shadow-md scale-105' : step > s.num ? 'bg-card border border-border text-foreground cursor-pointer hover:border-primary/50' : 'bg-muted/50 text-muted-foreground cursor-not-allowed opacity-60'}`}
          >
            <s.icon size={16} />
            <span className="hidden sm:inline">Step {s.num}: </span>
            {s.label}
          </button>
          {idx < 6 && <div className={`w-6 h-[2px] shrink-0 rounded-full transition-colors ${step > s.num ? 'bg-primary/50' : 'bg-border'}`} />}
        </React.Fragment>
      ))}
    </div>
  );

  if (isEdit && isReportLoading) {
    return <div className="p-8 animate-pulse text-center mt-20">Loading report configuration...</div>;
  }

  return (
    <div className="flex flex-col h-full bg-background font-sans max-w-6xl mx-auto w-full p-6 sm:p-8">
      <div className="mb-6">
        <h1 className="text-3xl font-extrabold text-foreground tracking-tight flex items-center gap-3">
          {isEdit ? 'Edit Report' : 'New Report Builder'}
        </h1>
        <p className="text-muted-foreground mt-2 text-base">Configure your database query visually step by step.</p>
      </div>

      {renderStepNav()}

      <div className="flex-1 bg-card border border-card-border rounded-2xl shadow-xl overflow-hidden flex flex-col min-h-[500px]">
        <div className="p-8 flex-1 overflow-auto bg-card relative">
          {step === 1 && <StepTables selectedTables={selectedTables} setSelectedTables={setSelectedTables} allTables={allTables} />}
          {step === 2 && <StepFields selectedTables={selectedTables} fields={fields} setFields={setFields} />}
          {step === 3 && <StepJoins selectedTables={selectedTables} joins={joins} setJoins={setJoins} />}
          {step === 4 && <StepCustomFields formulas={formulas} setFormulas={setFormulas} fields={fields} selectedTables={selectedTables} />}
          {step === 5 && <StepFilters selectedTables={selectedTables} filters={filters} setFilters={setFilters} />}
          {step === 6 && <StepRuntimeFilters selectedTables={selectedTables} runtimeFilters={runtimeFilters} setRuntimeFilters={setRuntimeFilters} />}
          {step === 7 && (
            <StepReview 
              name={name} setName={setName} 
              description={description} setDescription={setDescription}
              limit={limit} setLimit={setLimit}
            />
          )}
        </div>
        
        <div className="p-5 border-t border-card-border bg-muted/30 flex items-center justify-between shrink-0">
          <button 
            onClick={() => setStep(s => Math.max(1, s - 1))}
            disabled={step === 1}
            className="px-5 py-2.5 text-foreground font-bold flex items-center gap-2 hover:bg-card hover:shadow-sm border border-transparent hover:border-border rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ArrowLeft size={18} /> Back
          </button>
          
          {step < totalSteps ? (
            <button 
              onClick={() => setStep(s => s + 1)}
              disabled={!isStepValid()}
              className="bg-primary text-primary-foreground px-6 py-2.5 rounded-lg font-bold flex items-center gap-2 hover:bg-primary/90 transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next Step <ArrowRight size={18} />
            </button>
          ) : (
            <button 
              onClick={handleSave}
              disabled={!isStepValid() || createReport.isPending || updateReport.isPending}
              className="bg-emerald-600 text-white px-8 py-2.5 rounded-lg font-bold flex items-center gap-2 hover:bg-emerald-700 transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save size={18} /> 
              {isEdit ? 'Update Report' : 'Save & Run'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ColumnSelect({ tableName, value, onChange, className }: any) {
  const { data: columns } = useGetTableColumns(tableName, {
    query: { enabled: !!tableName }
  });
  
  return (
    <select value={value} onChange={onChange} className={className}>
      <option value="*">* (All Columns)</option>
      <option disabled>──────</option>
      {columns?.map((c: any) => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
      {!columns && value !== '*' && <option value={value}>{value}</option>}
    </select>
  );
}

function StepTables({ selectedTables, setSelectedTables, allTables }: any) {
  const toggleTable = (tableName: string) => {
    if (selectedTables.some((t: any) => t.tableName === tableName)) {
      setSelectedTables(selectedTables.filter((t: any) => t.tableName !== tableName));
    } else {
      const alias = `t${selectedTables.length + 1}`;
      setSelectedTables([...selectedTables, { tableName, alias, schemaName: 'public' }]);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Select Database Tables</h2>
        <p className="text-muted-foreground font-medium">Click on the tables you want to query data from.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {allTables?.map((t: any) => {
          const isSelected = selectedTables.some((st: any) => st.tableName === t.tableName);
          return (
            <div 
              key={t.tableName} 
              onClick={() => toggleTable(t.tableName)}
              className={`p-5 rounded-xl border-2 cursor-pointer transition-all duration-200 flex items-start gap-4 ${isSelected ? 'border-primary bg-primary/5 shadow-md shadow-primary/10 -translate-y-1' : 'border-border bg-card hover:border-primary/40 hover:-translate-y-0.5'}`}
            >
              <div className={`p-2 rounded-lg ${isSelected ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
                <TableIcon size={20} />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-foreground truncate" title={t.tableName}>{t.tableName}</div>
                <div className="text-xs text-muted-foreground font-semibold mt-1 uppercase tracking-wider">{t.schemaName}</div>
              </div>
            </div>
          );
        })}
      </div>
      {selectedTables.length > 0 && (
        <div className="mt-10 pt-8 border-t border-border">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <LinkIcon size={18} className="text-primary" />
            Table Aliases
          </h3>
          <div className="grid gap-3 max-w-2xl">
            {selectedTables.map((st: any, i: number) => (
              <div key={i} className="flex items-center gap-4 bg-muted/30 p-3 rounded-lg border border-border">
                <span className="font-mono font-semibold text-sm px-3 py-1.5 bg-card rounded-md border border-border flex-1 shadow-sm">{st.tableName}</span>
                <ArrowRight size={16} className="text-muted-foreground shrink-0" />
                <input 
                  type="text" 
                  value={st.alias} 
                  onChange={(e) => {
                    const newArr = [...selectedTables];
                    newArr[i].alias = e.target.value;
                    setSelectedTables(newArr);
                  }}
                  className="px-3 py-1.5 font-mono font-bold text-primary text-sm border-2 border-input focus:border-primary rounded-md bg-card w-32 shadow-sm focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StepFields({ selectedTables, fields, setFields }: any) {
  const addField = () => {
    setFields([...fields, { 
      tableAlias: selectedTables[0]?.alias || '', 
      columnName: '*', 
      alias: '', 
      visible: true 
    }]);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Configure Output Fields</h2>
        <p className="text-muted-foreground font-medium">Select which columns to return and apply aggregations.</p>
      </div>

      <div className="space-y-3">
        {fields.length === 0 && (
          <div className="text-center py-12 border-2 border-dashed border-border rounded-xl bg-muted/20">
            <Columns size={40} className="mx-auto mb-4 text-muted-foreground/40" />
            <p className="text-muted-foreground font-medium">No fields selected. Click below to add columns.</p>
          </div>
        )}
        {fields.map((f: any, i: number) => {
          const selectedTable = selectedTables.find((t: any) => t.alias === f.tableAlias);
          const tableName = selectedTable?.tableName;

          return (
            <div key={i} className="flex flex-wrap items-center gap-3 p-4 bg-card border border-border shadow-sm rounded-xl hover:border-primary/30 transition-colors">
              <select 
                value={f.tableAlias} 
                onChange={e => { const arr = [...fields]; arr[i].tableAlias = e.target.value; setFields(arr); }}
                className="bg-muted/50 border border-input rounded-lg px-3 py-2 text-sm font-bold font-mono w-36 focus:ring-2 focus:ring-primary focus:outline-none"
              >
                {selectedTables.map((t: any) => <option key={t.alias} value={t.alias}>{t.alias} ({t.tableName})</option>)}
              </select>
              <span className="text-muted-foreground font-bold">.</span>
              
              <ColumnSelect 
                tableName={tableName}
                value={f.columnName}
                onChange={(e: any) => { const arr = [...fields]; arr[i].columnName = e.target.value; setFields(arr); }}
                className="bg-muted/50 border border-input rounded-lg px-3 py-2 text-sm font-mono flex-1 min-w-[150px] font-semibold focus:ring-2 focus:ring-primary focus:outline-none"
              />

              <select 
                value={f.aggregation || ''} 
                onChange={e => { const arr = [...fields]; arr[i].aggregation = e.target.value || null; setFields(arr); }}
                className="bg-muted/50 border border-input rounded-lg px-3 py-2 text-sm font-semibold text-foreground focus:ring-2 focus:ring-primary focus:outline-none"
              >
                <option value="">Raw Value</option>
                {Object.values(ReportFieldAggregation).filter(Boolean).map((v: any) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
              <span className="text-muted-foreground text-sm font-bold uppercase mx-1">As</span>
              <input 
                placeholder="Display Name" 
                value={f.alias || ''} 
                onChange={e => { const arr = [...fields]; arr[i].alias = e.target.value; setFields(arr); }}
                className="bg-card border-2 border-input focus:border-primary rounded-lg px-3 py-2 text-sm font-semibold w-40 focus:outline-none shadow-sm"
              />
              <button onClick={() => setFields(fields.filter((_:any, idx:number) => idx !== i))} className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg ml-auto transition-colors">
                <Trash2 size={18} />
              </button>
            </div>
          );
        })}
      </div>

      <button onClick={addField} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18} /> Add Output Field
      </button>
    </div>
  );
}

function StepJoins({ selectedTables, joins, setJoins }: any) {
  if (selectedTables.length < 2) {
    return (
      <div className="flex flex-col items-center justify-center py-20 animate-in fade-in">
        <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mb-6">
          <LinkIcon size={32} className="text-muted-foreground/50" />
        </div>
        <h3 className="text-xl font-bold mb-2">Not enough tables</h3>
        <p className="text-muted-foreground font-medium text-center max-w-sm">Select at least 2 tables in Step 1 to configure relationships and joins.</p>
      </div>
    );
  }
  
  const addJoin = () => {
    setJoins([...joins, { 
      fromAlias: selectedTables[0].alias, 
      fromColumn: '', 
      toAlias: selectedTables[1].alias, 
      toColumn: '', 
      joinType: ReportJoinJoinType.LEFT 
    }]);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Table Relationships</h2>
        <p className="text-muted-foreground font-medium">Define how your selected tables connect to each other.</p>
      </div>

      <div className="space-y-4">
        {joins.map((j: any, i: number) => {
          const fromTableName = selectedTables.find((t:any) => t.alias === j.fromAlias)?.tableName;
          const toTableName = selectedTables.find((t:any) => t.alias === j.toAlias)?.tableName;

          return (
            <div key={i} className="flex flex-col gap-3 p-5 bg-card border border-border rounded-xl shadow-sm hover:border-primary/30 transition-colors">
              <div className="flex items-center gap-3 flex-wrap">
                <select value={j.joinType} onChange={e => { const arr = [...joins]; arr[i].joinType = e.target.value; setJoins(arr); }} className="bg-primary/10 text-primary border-none rounded-lg px-3 py-2 text-sm font-extrabold tracking-wide focus:outline-none focus:ring-2 focus:ring-primary/50">
                  {Object.values(ReportJoinJoinType).map(v => <option key={v} value={v}>{v} JOIN</option>)}
                </select>
                
                <div className="flex items-center gap-2 bg-muted/50 p-1.5 rounded-lg border border-border">
                  <select value={j.fromAlias} onChange={e => { const arr = [...joins]; arr[i].fromAlias = e.target.value; setJoins(arr); }} className="bg-transparent border-none px-2 py-1 text-sm font-bold font-mono focus:outline-none">
                    {selectedTables.map((t: any) => <option key={t.alias} value={t.alias}>{t.alias}</option>)}
                  </select>
                  <span className="text-muted-foreground font-bold">.</span>
                  <ColumnSelect 
                    tableName={fromTableName}
                    value={j.fromColumn}
                    onChange={(e:any) => { const arr = [...joins]; arr[i].fromColumn = e.target.value; setJoins(arr); }}
                    className="bg-card border border-input rounded-md px-2 py-1 text-sm font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-primary w-32"
                  />
                </div>

                <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center font-bold text-muted-foreground shrink-0 border border-border shadow-sm">
                  =
                </div>

                <div className="flex items-center gap-2 bg-muted/50 p-1.5 rounded-lg border border-border">
                  <select value={j.toAlias} onChange={e => { const arr = [...joins]; arr[i].toAlias = e.target.value; setJoins(arr); }} className="bg-transparent border-none px-2 py-1 text-sm font-bold font-mono focus:outline-none">
                    {selectedTables.map((t: any) => <option key={t.alias} value={t.alias}>{t.alias}</option>)}
                  </select>
                  <span className="text-muted-foreground font-bold">.</span>
                  <ColumnSelect 
                    tableName={toTableName}
                    value={j.toColumn}
                    onChange={(e:any) => { const arr = [...joins]; arr[i].toColumn = e.target.value; setJoins(arr); }}
                    className="bg-card border border-input rounded-md px-2 py-1 text-sm font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-primary w-32"
                  />
                </div>

                <button onClick={() => setJoins(joins.filter((_:any, idx:number) => idx !== i))} className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg ml-auto transition-colors">
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <button onClick={addJoin} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18} /> Add Join Condition
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// STEP 4 — CUSTOM FIELDS (Visual Builder + SQL mode)
// ─────────────────────────────────────────────────────────────────────────────

interface CFFieldRef { ref: string; label: string; }

function getCFFieldRefs(fields: any[]): CFFieldRef[] {
  return fields
    .filter((f: any) => f.columnName && f.columnName !== '*' && f.tableAlias)
    .map((f: any) => ({
      ref:   `"${f.tableAlias}"."${f.columnName}"`,
      label: f.alias
        ? `${f.alias} (${f.tableAlias}.${f.columnName})`
        : `${f.tableAlias}.${f.columnName}`,
    }));
}

function buildVisualSQL(vc: any): string {
  if (!vc?.category) return '';
  const resolveOp = (op: any): string => {
    if (!op) return '';
    return op.type === 'literal' ? String(op.value ?? '0') : String(op.fieldRef ?? '');
  };
  switch (vc.category) {
    case 'arithmetic': {
      const a = resolveOp(vc.operandA), b = resolveOp(vc.operandB);
      return a && b && vc.operator ? `(${a}) ${vc.operator} (${b})` : '';
    }
    case 'string': {
      const f0 = vc.args?.[0]?.fieldRef;
      if (!f0 || !vc.fn) return '';
      const n1 = vc.args?.[1]?.value ?? '1';
      const n2 = vc.args?.[2]?.value ?? '1';
      if (vc.fn === 'LEFT')      return `LEFT(${f0}, ${n1})`;
      if (vc.fn === 'RIGHT')     return `RIGHT(${f0}, ${n1})`;
      if (vc.fn === 'SUBSTRING') return `SUBSTRING(${f0} FROM ${n1} FOR ${n2})`;
      if (vc.fn === 'UPPER')     return `UPPER(${f0})`;
      if (vc.fn === 'LOWER')     return `LOWER(${f0})`;
      if (vc.fn === 'TRIM')      return `TRIM(${f0})`;
      if (vc.fn === 'CONCAT') {
        const parts = (vc.args ?? []).map((a: any) =>
          a.type === 'literal'
            ? `'${String(a.value ?? '').replace(/'/g, "''")}'`
            : a.fieldRef
        ).filter(Boolean);
        return parts.length ? `CONCAT(${parts.join(', ')})` : '';
      }
      return '';
    }
    case 'logic': {
      const whens = (vc.caseWhens ?? []).map((w: any) => {
        if (!w.condField || !w.condOp) return null;
        const nullOp = w.condOp === 'IS NULL' || w.condOp === 'IS NOT NULL';
        const cond = nullOp
          ? `${w.condField} ${w.condOp}`
          : `${w.condField} ${w.condOp} '${String(w.condVal ?? '').replace(/'/g, "''")}'`;
        return `WHEN ${cond} THEN '${String(w.result ?? '').replace(/'/g, "''")}'`;
      }).filter(Boolean);
      if (!whens.length) return '';
      const els = vc.caseElse != null ? ` ELSE '${String(vc.caseElse).replace(/'/g, "''")}'` : '';
      return `CASE ${whens.join(' ')}${els} END`;
    }
    case 'date': {
      const f = vc.dateField;
      if (!f || !vc.dateFn) return '';
      if (vc.dateFn === 'YEAR')    return `EXTRACT(YEAR FROM ${f})`;
      if (vc.dateFn === 'MONTH')   return `EXTRACT(MONTH FROM ${f})`;
      if (vc.dateFn === 'DAY')     return `EXTRACT(DAY FROM ${f})`;
      if (vc.dateFn === 'TRUNC_Y') return `DATE_TRUNC('year', ${f})`;
      if (vc.dateFn === 'TRUNC_M') return `DATE_TRUNC('month', ${f})`;
      if (vc.dateFn === 'TRUNC_W') return `DATE_TRUNC('week', ${f})`;
      return '';
    }
    case 'aggregation':
      return vc.aggFn && vc.aggField ? `${vc.aggFn}(${vc.aggField})` : '';
    default: return '';
  }
}

function OperandPicker({ value, onChange, fieldRefs, numericOnly }: {
  value: any; onChange: (v: any) => void; fieldRefs: CFFieldRef[]; numericOnly?: boolean;
}) {
  const isLiteral = !value || value.type === 'literal';
  return (
    <div className="flex gap-1.5 items-center flex-1 min-w-0">
      <div className="flex rounded-md border border-border overflow-hidden text-xs font-semibold shrink-0">
        <button onClick={() => onChange({ type: 'field', fieldRef: fieldRefs[0]?.ref ?? '' })}
          className={`px-2.5 py-1.5 transition-colors ${!isLiteral ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
          Field
        </button>
        <button onClick={() => onChange({ type: 'literal', value: '' })}
          className={`px-2.5 py-1.5 transition-colors ${isLiteral ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
          Nilai
        </button>
      </div>
      {isLiteral ? (
        <input type={numericOnly ? 'number' : 'text'} value={value?.value ?? ''}
          onChange={e => onChange({ type: 'literal', value: e.target.value })}
          placeholder={numericOnly ? '0' : 'teks...'}
          className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono" />
      ) : (
        <select value={value?.fieldRef ?? ''}
          onChange={e => onChange({ type: 'field', fieldRef: e.target.value })}
          className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono">
          <option value="">— pilih field —</option>
          {fieldRefs.map(fr => <option key={fr.ref} value={fr.ref}>{fr.label}</option>)}
        </select>
      )}
    </div>
  );
}

function CFFieldPicker({ value, onChange, fieldRefs }: {
  value: string; onChange: (v: string) => void; fieldRefs: CFFieldRef[];
}) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      className="flex-1 min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono">
      <option value="">— pilih field —</option>
      {fieldRefs.map(fr => <option key={fr.ref} value={fr.ref}>{fr.label}</option>)}
    </select>
  );
}

function VisualBuilderForm({ vc, onChange, fieldRefs }: {
  vc: any; onChange: (vc: any) => void; fieldRefs: CFFieldRef[];
}) {
  const cat = vc?.category ?? 'arithmetic';
  const update = (patch: any) => onChange({ ...vc, ...patch });

  const CATS = [
    { id: 'arithmetic',  label: 'Aritmatika', badge: '±' },
    { id: 'string',      label: 'String',      badge: 'Aa' },
    { id: 'logic',       label: 'Logika',      badge: 'if' },
    { id: 'date',        label: 'Tanggal',     badge: '📅' },
    { id: 'aggregation', label: 'Agregasi',    badge: 'Σ' },
  ];

  return (
    <div className="space-y-4">
      {/* Category pills */}
      <div className="flex flex-wrap gap-2">
        {CATS.map(c => (
          <button key={c.id} onClick={() => onChange({ category: c.id })}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border transition-all ${
              cat === c.id
                ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                : 'bg-background text-muted-foreground border-border hover:border-primary/50'
            }`}>
            <span className="font-mono text-xs">{c.badge}</span> {c.label}
          </button>
        ))}
      </div>

      {/* ── Arithmetic ── */}
      {cat === 'arithmetic' && (
        <div className="space-y-3 p-4 bg-muted/20 rounded-xl border border-border">
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Operand A</p>
            <OperandPicker value={vc?.operandA} onChange={v => update({ operandA: v })} fieldRefs={fieldRefs} />
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Operator</p>
            <div className="flex gap-2">
              {[{op:'+',label:'+ Tambah'},{op:'-',label:'− Kurang'},{op:'*',label:'× Kali'},{op:'/',label:'÷ Bagi'}].map(({op,label}) => (
                <button key={op} onClick={() => update({ operator: op })}
                  className={`flex-1 py-2 text-sm font-extrabold rounded-lg border transition-colors ${
                    vc?.operator === op
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-foreground border-border hover:border-primary/50'
                  }`}>{label}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Operand B</p>
            <OperandPicker value={vc?.operandB} onChange={v => update({ operandB: v })} fieldRefs={fieldRefs} />
          </div>
        </div>
      )}

      {/* ── String ── */}
      {cat === 'string' && (
        <div className="space-y-3 p-4 bg-muted/20 rounded-xl border border-border">
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Fungsi String</p>
            <select value={vc?.fn ?? 'LEFT'}
              onChange={e => onChange({ category: 'string', fn: e.target.value, args: [] })}
              className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40">
              {[
                { fn: 'LEFT',      label: 'LEFT — N karakter dari kiri' },
                { fn: 'RIGHT',     label: 'RIGHT — N karakter dari kanan' },
                { fn: 'SUBSTRING', label: 'SUBSTRING — Potong dari posisi tertentu' },
                { fn: 'UPPER',     label: 'UPPER — Jadikan huruf kapital' },
                { fn: 'LOWER',     label: 'LOWER — Jadikan huruf kecil' },
                { fn: 'TRIM',      label: 'TRIM — Hapus spasi di kiri-kanan' },
                { fn: 'CONCAT',    label: 'CONCAT — Gabungkan beberapa nilai/field' },
              ].map(({fn,label}) => <option key={fn} value={fn}>{label}</option>)}
            </select>
          </div>

          {/* LEFT / RIGHT */}
          {(vc?.fn === 'LEFT' || vc?.fn === 'RIGHT' || !vc?.fn) && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Field Sumber</p>
              <CFFieldPicker value={vc?.args?.[0]?.fieldRef ?? ''} fieldRefs={fieldRefs}
                onChange={ref => { const args=[...(vc?.args||[])]; args[0]={type:'field',fieldRef:ref}; update({args}); }} />
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Jumlah Karakter</p>
              <input type="number" min={1} value={vc?.args?.[1]?.value ?? '3'}
                onChange={e => { const args=[...(vc?.args||[{}])]; args[1]={type:'literal',value:e.target.value}; update({args}); }}
                className="w-28 px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono" />
            </div>
          )}

          {/* SUBSTRING */}
          {vc?.fn === 'SUBSTRING' && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Field Sumber</p>
              <CFFieldPicker value={vc?.args?.[0]?.fieldRef ?? ''} fieldRefs={fieldRefs}
                onChange={ref => { const args=[...(vc?.args||[])]; args[0]={type:'field',fieldRef:ref}; update({args}); }} />
              <div className="flex gap-4">
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Dari Posisi</p>
                  <input type="number" min={1} value={vc?.args?.[1]?.value ?? '1'}
                    onChange={e => { const args=[...(vc?.args||[{},{},{}])]; args[1]={type:'literal',value:e.target.value}; update({args}); }}
                    className="w-24 px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono" />
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Panjang</p>
                  <input type="number" min={1} value={vc?.args?.[2]?.value ?? '1'}
                    onChange={e => { const args=[...(vc?.args||[{},{},{}])]; args[2]={type:'literal',value:e.target.value}; update({args}); }}
                    className="w-24 px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono" />
                </div>
              </div>
            </div>
          )}

          {/* UPPER / LOWER / TRIM */}
          {(vc?.fn === 'UPPER' || vc?.fn === 'LOWER' || vc?.fn === 'TRIM') && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Field Sumber</p>
              <CFFieldPicker value={vc?.args?.[0]?.fieldRef ?? ''} fieldRefs={fieldRefs}
                onChange={ref => update({ args: [{ type: 'field', fieldRef: ref }] })} />
            </div>
          )}

          {/* CONCAT */}
          {vc?.fn === 'CONCAT' && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Bagian-bagian (Field atau Teks Literal)</p>
              {(vc?.args?.length ? vc.args : [{type:'field',fieldRef:''},{type:'field',fieldRef:''}]).map((arg: any, ai: number) => (
                <div key={ai} className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-mono w-5 shrink-0">{ai+1}.</span>
                  <OperandPicker value={arg} fieldRefs={fieldRefs}
                    onChange={v => { const args=[...(vc?.args||[{},{}])]; args[ai]=v; update({args}); }} />
                  {(vc?.args?.length ?? 2) > 1 && (
                    <button onClick={() => { const args=(vc?.args||[]).filter((_:any,i:number)=>i!==ai); update({args}); }}
                      className="p-1.5 text-muted-foreground hover:text-destructive transition-colors shrink-0"><Trash2 size={13}/></button>
                  )}
                </div>
              ))}
              <button onClick={() => { const args=[...(vc?.args||[{},{}]),{type:'literal',value:''}]; update({args}); }}
                className="flex items-center gap-1 text-xs text-primary font-semibold hover:underline">
                <Plus size={12}/> Tambah bagian
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Logic ── */}
      {cat === 'logic' && (
        <div className="space-y-3 p-4 bg-muted/20 rounded-xl border border-border">
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">CASE WHEN … THEN … END</p>
          {(vc?.caseWhens ?? []).map((w: any, wi: number) => (
            <div key={wi} className="flex flex-wrap items-end gap-2 p-3 bg-background border border-border rounded-xl">
              <div className="flex-1 min-w-[140px]">
                <p className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Field</p>
                <CFFieldPicker value={w.condField ?? ''} fieldRefs={fieldRefs}
                  onChange={v => { const arr=[...(vc?.caseWhens||[])]; arr[wi]={...arr[wi],condField:v}; update({caseWhens:arr}); }} />
              </div>
              <div className="w-28 shrink-0">
                <p className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Operator</p>
                <select value={w.condOp ?? '='} onChange={e => { const arr=[...(vc?.caseWhens||[])]; arr[wi]={...arr[wi],condOp:e.target.value}; update({caseWhens:arr}); }}
                  className="w-full px-2 py-1.5 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary/40 font-mono">
                  {['=','!=','>','<','>=','<=','LIKE','IS NULL','IS NOT NULL'].map(op=><option key={op} value={op}>{op}</option>)}
                </select>
              </div>
              {w.condOp !== 'IS NULL' && w.condOp !== 'IS NOT NULL' && (
                <div className="flex-1 min-w-[100px]">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Nilai</p>
                  <input value={w.condVal ?? ''} onChange={e => { const arr=[...(vc?.caseWhens||[])]; arr[wi]={...arr[wi],condVal:e.target.value}; update({caseWhens:arr}); }}
                    className="w-full px-2 py-1.5 text-xs border border-border rounded-md bg-background focus:outline-none" placeholder="nilai..."/>
                </div>
              )}
              <div className="flex-1 min-w-[100px]">
                <p className="text-[10px] font-bold text-muted-foreground uppercase mb-1">THEN (hasil)</p>
                <input value={w.result ?? ''} onChange={e => { const arr=[...(vc?.caseWhens||[])]; arr[wi]={...arr[wi],result:e.target.value}; update({caseWhens:arr}); }}
                  className="w-full px-2 py-1.5 text-xs border border-border rounded-md bg-background focus:outline-none" placeholder="hasil..."/>
              </div>
              <button onClick={() => { const arr=(vc?.caseWhens||[]).filter((_:any,i:number)=>i!==wi); update({caseWhens:arr}); }}
                className="p-1.5 text-muted-foreground hover:text-destructive transition-colors shrink-0 self-end mb-0.5"><Trash2 size={14}/></button>
            </div>
          ))}
          <button onClick={() => { const arr=[...(vc?.caseWhens||[]),{condField:fieldRefs[0]?.ref??'',condOp:'=',condVal:'',result:''}]; update({caseWhens:arr}); }}
            className="flex items-center gap-1 text-xs text-primary font-semibold hover:underline">
            <Plus size={12}/> Tambah kondisi WHEN
          </button>
          <div className="flex items-center gap-2 pt-1">
            <span className="text-xs font-bold text-muted-foreground uppercase shrink-0">ELSE</span>
            <input value={vc?.caseElse ?? ''} onChange={e => update({ caseElse: e.target.value })}
              className="flex-1 px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40"
              placeholder="nilai default jika tidak ada kondisi cocok (kosong = NULL)"/>
          </div>
        </div>
      )}

      {/* ── Date ── */}
      {cat === 'date' && (
        <div className="space-y-3 p-4 bg-muted/20 rounded-xl border border-border">
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Fungsi Tanggal</p>
            <select value={vc?.dateFn ?? 'YEAR'} onChange={e => update({ dateFn: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40">
              {[
                { fn: 'YEAR',    label: 'Ambil Tahun — EXTRACT(YEAR FROM ...)' },
                { fn: 'MONTH',   label: 'Ambil Bulan — EXTRACT(MONTH FROM ...)' },
                { fn: 'DAY',     label: 'Ambil Hari — EXTRACT(DAY FROM ...)' },
                { fn: 'TRUNC_Y', label: 'Potong ke Tahun — DATE_TRUNC(year, ...)' },
                { fn: 'TRUNC_M', label: 'Potong ke Bulan — DATE_TRUNC(month, ...)' },
                { fn: 'TRUNC_W', label: 'Potong ke Minggu — DATE_TRUNC(week, ...)' },
              ].map(({fn,label}) => <option key={fn} value={fn}>{label}</option>)}
            </select>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Field Tanggal / Timestamp</p>
            <CFFieldPicker value={vc?.dateField ?? ''} fieldRefs={fieldRefs} onChange={ref => update({ dateField: ref })} />
          </div>
        </div>
      )}

      {/* ── Aggregation ── */}
      {cat === 'aggregation' && (
        <div className="space-y-3 p-4 bg-muted/20 rounded-xl border border-border">
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Fungsi Agregasi</p>
            <div className="flex gap-2 flex-wrap">
              {['SUM','AVG','COUNT','MIN','MAX'].map(fn => (
                <button key={fn} onClick={() => update({ aggFn: fn })}
                  className={`px-4 py-2 rounded-lg text-sm font-extrabold border transition-colors ${
                    vc?.aggFn === fn
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-foreground border-border hover:border-primary/50'
                  }`}>{fn}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Field</p>
            <CFFieldPicker value={vc?.aggField ?? ''} fieldRefs={fieldRefs} onChange={ref => update({ aggField: ref })} />
          </div>
        </div>
      )}
    </div>
  );
}

function StepCustomFields({ formulas, setFormulas, fields }: any) {
  const [editIdx, setEditIdx] = React.useState<number | null>(null);
  const [nameErrors, setNameErrors] = React.useState<Record<number, string>>({});

  const fieldRefs = getCFFieldRefs(fields);

  const addFormula = () => {
    const idx = formulas.length;
    setFormulas([...formulas, {
      name: `field_${idx + 1}`,
      alias: '',
      expression: '',
      mode: 'visual',
      visualConfig: { category: 'arithmetic' },
    }]);
    setEditIdx(idx);
  };

  const updateFormula = (idx: number, patch: any) => {
    const arr = [...formulas];
    arr[idx] = { ...arr[idx], ...patch };
    // regenerate SQL when visual config changes
    if (arr[idx].mode === 'visual' && arr[idx].visualConfig) {
      arr[idx].expression = buildVisualSQL(arr[idx].visualConfig);
    }
    setFormulas(arr);
  };

  const deleteFormula = (idx: number) => {
    setFormulas(formulas.filter((_: any, i: number) => i !== idx));
    if (editIdx === idx) setEditIdx(null);
    else if (editIdx !== null && editIdx > idx) setEditIdx(editIdx - 1);
  };

  const validateName = (name: string, idx: number): string => {
    if (!name.trim()) return 'Nama tidak boleh kosong';
    if (/\s/.test(name)) return 'Nama tidak boleh mengandung spasi';
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) return 'Hanya huruf, angka, dan underscore (_)';
    if (formulas.some((f: any, i: number) => i !== idx && f.name === name)) return 'Nama sudah dipakai formula lain';
    return '';
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-1 text-foreground tracking-tight flex items-center gap-2">
          <Sigma size={22} className="text-primary" /> Custom Fields
        </h2>
        <p className="text-muted-foreground font-medium">
          Buat kolom kalkulasi dari field Step 2. Gunakan <strong>Visual Builder</strong> untuk operasi umum,
          atau <strong>SQL Lanjutan</strong> untuk ekspresi bebas.
        </p>
      </div>

      {fieldRefs.length === 0 && (
        <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>
            Belum ada field spesifik di Step 2. Kembali ke Step 2 dan tambahkan field (bukan <code className="font-mono text-xs bg-amber-100 px-1 rounded">*</code>) —
            field tersebut akan muncul sebagai pilihan di Visual Builder.
          </span>
        </div>
      )}

      <div className="space-y-3">
        {formulas.length === 0 && (
          <div className="text-center py-12 border-2 border-dashed border-border rounded-xl bg-muted/20">
            <Sigma size={40} className="mx-auto mb-4 text-muted-foreground/40" />
            <p className="text-muted-foreground font-medium">Belum ada custom field. Klik tombol di bawah untuk menambahkan.</p>
          </div>
        )}

        {formulas.map((f: any, i: number) => {
          const isOpen = editIdx === i;
          const mode = f.mode ?? 'sql'; // backward compat: old formulas = sql mode
          const previewSQL = mode === 'visual' ? buildVisualSQL(f.visualConfig) : f.expression;
          const nameErr = nameErrors[i] ?? '';

          return (
            <div key={i} className={`border rounded-xl shadow-sm transition-all overflow-hidden ${
              isOpen ? 'border-primary/60 shadow-primary/10' : 'border-border bg-card hover:border-primary/30'
            }`}>
              {/* ── Collapsed header ── */}
              <div className={`flex items-center gap-3 p-4 ${isOpen ? 'bg-primary/5' : ''}`}>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${
                  mode === 'visual' ? 'bg-violet-100 text-violet-700' : 'bg-amber-100 text-amber-700'
                }`}>
                  {mode === 'visual' ? '✦' : '<>'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold font-mono text-sm">{f.name || '(tanpa nama)'}</span>
                    {f.alias && <span className="text-xs text-muted-foreground">→ "{f.alias}"</span>}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                      mode === 'visual' ? 'bg-violet-100 text-violet-600' : 'bg-amber-100 text-amber-600'
                    }`}>{mode === 'visual' ? 'Visual' : 'SQL'}</span>
                  </div>
                  {previewSQL
                    ? <p className="text-xs font-mono text-muted-foreground mt-0.5 truncate">{previewSQL}</p>
                    : <p className="text-xs text-muted-foreground/60 italic mt-0.5">Belum dikonfigurasi</p>
                  }
                  {nameErr && <p className="text-xs text-destructive mt-0.5">{nameErr}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => setEditIdx(isOpen ? null : i)}
                    className={`p-2 rounded-lg transition-colors ${isOpen ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
                    {isOpen ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
                  </button>
                  <button onClick={() => deleteFormula(i)}
                    className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors">
                    <Trash2 size={16}/>
                  </button>
                </div>
              </div>

              {/* ── Expanded editor ── */}
              {isOpen && (
                <div className="border-t border-border bg-card p-5 space-y-5">
                  {/* Name + Alias */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                        Nama Identifikasi <span className="text-destructive">*</span>
                      </label>
                      <input value={f.name}
                        onChange={e => {
                          const err = validateName(e.target.value, i);
                          setNameErrors(prev => ({ ...prev, [i]: err }));
                          updateFormula(i, { name: e.target.value });
                        }}
                        placeholder="misal: margin_persen"
                        className={`w-full px-3 py-2 font-mono text-sm border-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                          nameErr ? 'border-destructive bg-destructive/5' : 'border-input bg-card'
                        }`}
                      />
                      {nameErr
                        ? <p className="text-xs text-destructive mt-1">{nameErr}</p>
                        : <p className="text-[10px] text-muted-foreground mt-1">Hanya huruf, angka, underscore. Tidak boleh ada spasi.</p>
                      }
                    </div>
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Nama Tampilan (Header Kolom)</label>
                      <input value={f.alias}
                        onChange={e => updateFormula(i, { alias: e.target.value })}
                        placeholder="misal: Margin (%)"
                        className="w-full px-3 py-2 text-sm border-2 border-input bg-card rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>
                  </div>

                  {/* Mode toggle */}
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Mode:</span>
                    <div className="flex rounded-lg border border-border overflow-hidden">
                      <button onClick={() => updateFormula(i, { mode: 'visual', visualConfig: f.visualConfig || { category: 'arithmetic' } })}
                        className={`flex items-center gap-1.5 px-4 py-2 text-sm font-semibold transition-colors ${
                          mode === 'visual' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'
                        }`}>
                        <Wand2 size={14}/> Visual Builder
                      </button>
                      <button onClick={() => updateFormula(i, { mode: 'sql' })}
                        className={`flex items-center gap-1.5 px-4 py-2 text-sm font-semibold transition-colors ${
                          mode === 'sql' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'
                        }`}>
                        <Code2 size={14}/> SQL Lanjutan
                      </button>
                    </div>
                    {mode === 'visual' && (
                      <span className="text-xs text-muted-foreground">SQL di-generate otomatis dari form di bawah</span>
                    )}
                  </div>

                  {/* Visual builder */}
                  {mode === 'visual' && (
                    <VisualBuilderForm
                      vc={f.visualConfig || { category: 'arithmetic' }}
                      onChange={vc => updateFormula(i, { visualConfig: vc })}
                      fieldRefs={fieldRefs}
                    />
                  )}

                  {/* SQL textarea (lanjutan) */}
                  {mode === 'sql' && (
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Ekspresi SQL</label>
                      <textarea value={f.expression}
                        onChange={e => updateFormula(i, { expression: e.target.value })}
                        className="w-full bg-sidebar text-primary-foreground border-none rounded-xl px-5 py-4 text-sm font-mono font-medium focus:ring-2 focus:ring-primary outline-none shadow-inner"
                        rows={3}
                        placeholder={`cth: "t1"."harga" * "t1"."qty" * (1 - "t1"."diskon" / 100)`}
                      />
                    </div>
                  )}

                  {/* SQL preview (visual mode) */}
                  {mode === 'visual' && (
                    <div className={`rounded-lg px-4 py-3 border text-sm font-mono ${
                      previewSQL
                        ? 'bg-sidebar text-primary-foreground border-transparent'
                        : 'bg-muted/30 text-muted-foreground border-dashed border-border'
                    }`}>
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-60 mr-2">SQL:</span>
                      {previewSQL || 'Lengkapi form di atas untuk melihat preview SQL…'}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button onClick={addFormula} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18}/> Tambah Custom Field
      </button>
    </div>
  );
}

function StepFilters({ selectedTables, filters, setFilters }: any) {
  const addFilter = () => {
    setFilters([...filters, { 
      tableAlias: selectedTables[0]?.alias || '', 
      columnName: '', 
      operator: ReportFilterOperator['='], 
      value: '' 
    }]);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Data Filters</h2>
        <p className="text-muted-foreground font-medium">Restrict the rows returned by your query.</p>
      </div>

      <div className="space-y-4">
        {filters.length === 0 && (
          <div className="text-center py-12 border-2 border-dashed border-border rounded-xl bg-muted/20">
            <Filter size={40} className="mx-auto mb-4 text-muted-foreground/40" />
            <p className="text-muted-foreground font-medium">No filters active. All rows will be returned.</p>
          </div>
        )}
        {filters.map((f: any, i: number) => {
          const selectedTable = selectedTables.find((t: any) => t.alias === f.tableAlias);
          const tableName = selectedTable?.tableName;
          
          return (
            <div key={i} className="flex flex-wrap items-center gap-3 p-4 bg-card border border-border rounded-xl shadow-sm hover:border-primary/30 transition-colors">
              <select value={f.tableAlias} onChange={e => { const arr = [...filters]; arr[i].tableAlias = e.target.value; setFilters(arr); }} className="bg-muted/50 border border-input rounded-lg px-3 py-2.5 text-sm font-mono font-bold w-32 focus:outline-none focus:ring-2 focus:ring-primary">
                {selectedTables.map((t: any) => <option key={t.alias} value={t.alias}>{t.alias} ({t.tableName})</option>)}
              </select>
              <span className="text-muted-foreground font-bold">.</span>
              
              <ColumnSelect 
                tableName={tableName}
                value={f.columnName}
                onChange={(e: any) => { const arr = [...filters]; arr[i].columnName = e.target.value; setFilters(arr); }}
                className="bg-muted/50 border border-input rounded-lg px-3 py-2.5 text-sm font-mono font-semibold flex-1 min-w-[150px] focus:outline-none focus:ring-2 focus:ring-primary"
              />
              
              <select value={f.operator} onChange={e => { const arr = [...filters]; arr[i].operator = e.target.value; setFilters(arr); }} className="bg-primary/10 text-primary border-none rounded-lg px-3 py-2.5 text-sm font-extrabold focus:outline-none focus:ring-2 focus:ring-primary/50 text-center w-20">
                {Object.values(ReportFilterOperator).map(v => <option key={v} value={v}>{v}</option>)}
              </select>
              
              {f.operator !== ReportFilterOperator.IS_NULL && f.operator !== ReportFilterOperator.IS_NOT_NULL && (
                <input value={f.value || ''} onChange={e => { const arr = [...filters]; arr[i].value = e.target.value; setFilters(arr); }} className="bg-card border-2 border-input focus:border-primary rounded-lg px-4 py-2.5 text-sm font-semibold flex-1 min-w-[180px] shadow-sm focus:outline-none" placeholder="Enter value..." />
              )}
              
              <button onClick={() => setFilters(filters.filter((_:any, idx:number) => idx !== i))} className="p-2.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg ml-auto transition-colors">
                <Trash2 size={18} />
              </button>
            </div>
          );
        })}
      </div>
      <button onClick={addFilter} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18} /> Add Filter Rule
      </button>
    </div>
  );
}

const FILTER_KIND_OPTIONS = [
  { value: 'field',      label: 'Nilai Field',    icon: AlignLeft,    desc: 'Input teks/angka untuk filter kolom tertentu' },
  { value: 'date-range', label: 'Range Tanggal',  icon: CalendarRange, desc: 'Filter dari tanggal sampai tanggal' },
  { value: 'month-year', label: 'Bulan & Tahun',  icon: Calendar,      desc: 'Filter berdasarkan bulan dan tahun' },
];

const FIELD_OPERATORS = ['=', '!=', '>', '<', '>=', '<=', 'LIKE', 'IN'];

function StepRuntimeFilters({ selectedTables, runtimeFilters, setRuntimeFilters }: any) {
  const addFilter = () => {
    setRuntimeFilters([...runtimeFilters, {
      id: Math.random().toString(36).slice(2, 10),
      label: '',
      tableAlias: selectedTables[0]?.alias || '',
      columnName: '',
      filterKind: 'field',
      operator: '=',
      required: false,
    }]);
  };

  const update = (i: number, patch: any) => {
    const arr = [...runtimeFilters];
    arr[i] = { ...arr[i], ...patch };
    setRuntimeFilters(arr);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-1 text-foreground tracking-tight flex items-center gap-2">
          <SlidersHorizontal size={22} className="text-primary" /> Runtime Filters
        </h2>
        <p className="text-muted-foreground font-medium">
          Tentukan filter interaktif yang muncul saat pengguna menjalankan report ini.
          Filter ini tidak mengubah query — nilai diisi pengguna setiap kali report dijalankan.
        </p>
      </div>

      {/* Kind legend */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {FILTER_KIND_OPTIONS.map(k => (
          <div key={k.value} className="flex items-start gap-3 p-3 bg-muted/30 border border-border rounded-xl">
            <div className="p-2 bg-primary/10 rounded-lg text-primary shrink-0"><k.icon size={16} /></div>
            <div>
              <p className="text-xs font-bold text-foreground">{k.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{k.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        {runtimeFilters.length === 0 && (
          <div className="text-center py-12 border-2 border-dashed border-border rounded-xl bg-muted/20">
            <SlidersHorizontal size={40} className="mx-auto mb-4 text-muted-foreground/40" />
            <p className="text-muted-foreground font-medium">Belum ada runtime filter. Report akan langsung berjalan tanpa filter interaktif.</p>
          </div>
        )}

        {runtimeFilters.map((rf: any, i: number) => {
          const selectedTable = selectedTables.find((t: any) => t.alias === rf.tableAlias);
          const tableName = selectedTable?.tableName;
          return (
            <div key={rf.id} className="p-5 bg-card border border-border rounded-xl shadow-sm hover:border-primary/30 transition-colors space-y-4">
              {/* Row 1: Label + Kind */}
              <div className="flex flex-wrap items-start gap-4">
                <div className="flex-1 min-w-[200px]">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Label yang ditampilkan ke pengguna</label>
                  <input
                    value={rf.label}
                    onChange={e => update(i, { label: e.target.value })}
                    placeholder="cth: Periode GRPO, Status, Gudang..."
                    className="w-full bg-card border-2 border-input focus:border-primary rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none shadow-sm"
                  />
                </div>
                <div className="min-w-[180px]">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Tipe Filter</label>
                  <div className="flex rounded-lg border border-border overflow-hidden">
                    {FILTER_KIND_OPTIONS.map(k => (
                      <button
                        key={k.value}
                        onClick={() => update(i, { filterKind: k.value })}
                        title={k.label}
                        className={`flex-1 flex items-center justify-center p-2.5 text-xs font-semibold transition-colors ${rf.filterKind === k.value ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}
                      >
                        <k.icon size={14} className="mr-1" />{k.label.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end pb-0.5">
                  <button
                    onClick={() => update(i, { required: !rf.required })}
                    title={rf.required ? 'Wajib diisi' : 'Opsional'}
                    className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-lg transition-colors ${rf.required ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-border text-muted-foreground hover:bg-muted'}`}
                  >
                    <ToggleLeft size={14} /> {rf.required ? 'Wajib' : 'Opsional'}
                  </button>
                  <button onClick={() => setRuntimeFilters(runtimeFilters.filter((_: any, idx: number) => idx !== i))} className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors">
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              {/* Row 2: Table.Column + Operator (for field kind) */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Tabel</label>
                  <select value={rf.tableAlias} onChange={e => update(i, { tableAlias: e.target.value, columnName: '' })}
                    className="bg-muted/50 border border-input rounded-lg px-3 py-2 text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-primary">
                    {selectedTables.map((t: any) => <option key={t.alias} value={t.alias}>{t.alias} ({t.tableName})</option>)}
                  </select>
                </div>
                <span className="text-muted-foreground font-bold self-end pb-2">.</span>
                <div className="flex flex-col gap-1 flex-1 min-w-[150px]">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Kolom</label>
                  <ColumnSelect
                    tableName={tableName}
                    value={rf.columnName}
                    onChange={(e: any) => update(i, { columnName: e.target.value })}
                    className="bg-muted/50 border border-input rounded-lg px-3 py-2 text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                {rf.filterKind === 'field' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Operator</label>
                    <select value={rf.operator || '='} onChange={e => update(i, { operator: e.target.value })}
                      className="bg-primary/10 text-primary border-none rounded-lg px-3 py-2 text-sm font-extrabold focus:outline-none focus:ring-2 focus:ring-primary/50">
                      {FIELD_OPERATORS.map(op => <option key={op} value={op}>{op}</option>)}
                    </select>
                  </div>
                )}
                {/* Visual preview of how this filter will appear */}
                <div className="self-end pb-1 ml-auto text-xs text-muted-foreground italic border border-dashed border-border rounded-lg px-3 py-2 bg-muted/20">
                  {rf.filterKind === 'field' && <span>Pengguna mengisi nilai untuk <strong>{rf.label || 'filter ini'}</strong></span>}
                  {rf.filterKind === 'date-range' && <span>Pengguna pilih rentang tanggal untuk <strong>{rf.label || 'filter ini'}</strong></span>}
                  {rf.filterKind === 'month-year' && <span>Pengguna pilih bulan & tahun untuk <strong>{rf.label || 'filter ini'}</strong></span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <button onClick={addFilter} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18} /> Tambah Runtime Filter
      </button>
    </div>
  );
}

function StepReview({ name, setName, description, setDescription, limit, setLimit }: any) {
  return (
    <div className="space-y-8 max-w-3xl animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Review & Save</h2>
        <p className="text-muted-foreground font-medium">Final details before creating your report.</p>
      </div>

      <div className="space-y-6 pt-6 border-t border-border">
        <div>
          <label className="text-sm font-bold text-foreground block mb-2 tracking-wide uppercase">Report Name <span className="text-destructive">*</span></label>
          <input 
            type="text" 
            value={name} 
            onChange={e => setName(e.target.value)} 
            className="w-full bg-card border-2 border-input rounded-xl px-5 py-3 text-lg font-semibold focus:outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary shadow-sm transition-all"
            placeholder="e.g. Monthly Revenue by Region"
          />
        </div>
        <div>
          <label className="text-sm font-bold text-foreground block mb-2 tracking-wide uppercase">Description</label>
          <textarea 
            value={description} 
            onChange={e => setDescription(e.target.value)} 
            className="w-full bg-card border-2 border-input rounded-xl px-5 py-3 font-medium focus:outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary shadow-sm transition-all resize-none"
            placeholder="Optional context about what this report shows"
            rows={4}
          />
        </div>
        <div className="p-5 bg-muted/30 border border-border rounded-xl">
          <label className="text-sm font-bold text-foreground block mb-2 tracking-wide uppercase">Execution Limits</label>
          <div className="flex items-center gap-4">
            <div className="relative">
              <input 
                type="number" 
                value={limit || ''} 
                onChange={e => setLimit(e.target.value ? Number(e.target.value) : null)} 
                className="w-full sm:w-48 bg-card border-2 border-input rounded-lg pl-10 pr-4 py-2 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary shadow-sm"
                placeholder="No limit"
              />
              <Hash size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground font-medium">Maximum rows to return. Leave empty for no limit.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
