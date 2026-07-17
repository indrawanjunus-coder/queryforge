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
  SlidersHorizontal, Calendar, CalendarRange, AlignLeft, ToggleLeft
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
        { num: 4, label: 'Formulas', icon: Sigma },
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
          {step === 4 && <StepFormulas formulas={formulas} setFormulas={setFormulas} />}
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

function StepFormulas({ formulas, setFormulas }: any) {
  const addFormula = () => {
    setFormulas([...formulas, { name: `calc_${formulas.length + 1}`, expression: '', alias: '' }]);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
      <div>
        <h2 className="text-2xl font-extrabold mb-2 text-foreground tracking-tight">Custom Formulas</h2>
        <p className="text-muted-foreground font-medium">Write raw SQL expressions for advanced calculations.</p>
      </div>

      <div className="space-y-5">
        {formulas.map((f: any, i: number) => (
          <div key={i} className="flex flex-col gap-4 p-6 bg-card border border-border rounded-xl shadow-sm relative group hover:border-primary/30 transition-colors">
            <button onClick={() => setFormulas(formulas.filter((_:any, idx:number) => idx !== i))} className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg opacity-0 group-hover:opacity-100 transition-all">
              <Trash2 size={18} />
            </button>
            <div className="flex gap-6 items-start pr-12">
              <div className="w-1/3">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-2">Identifier</label>
                <input value={f.name} onChange={e => { const arr = [...formulas]; arr[i].name = e.target.value; setFormulas(arr); }} className="w-full bg-muted/50 border-2 border-input focus:border-primary rounded-lg px-4 py-2 text-sm font-mono font-bold focus:outline-none shadow-sm transition-colors" placeholder="e.g. margin_calc" />
              </div>
              <div className="w-1/3">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-2">Display Name</label>
                <input value={f.alias} onChange={e => { const arr = [...formulas]; arr[i].alias = e.target.value; setFormulas(arr); }} className="w-full bg-muted/50 border-2 border-input focus:border-primary rounded-lg px-4 py-2 text-sm font-semibold focus:outline-none shadow-sm transition-colors" placeholder="e.g. Profit Margin" />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-2">SQL Expression</label>
              <textarea 
                value={f.expression} 
                onChange={e => { const arr = [...formulas]; arr[i].expression = e.target.value; setFormulas(arr); }} 
                className="w-full bg-sidebar text-primary-foreground border-none rounded-xl px-5 py-4 text-sm font-mono font-medium focus:ring-2 focus:ring-primary outline-none shadow-inner" 
                rows={3}
                placeholder={`e.g. "t1"."revenue" - "t1"."cost"`}
              />
            </div>
          </div>
        ))}
      </div>
      <button onClick={addFormula} className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary-foreground border-2 border-dashed border-primary/40 p-4 rounded-xl w-full justify-center bg-primary/5 hover:bg-primary transition-all duration-300 shadow-sm">
        <Plus size={18} /> Add Formula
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
