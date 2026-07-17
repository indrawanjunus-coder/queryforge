import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap,
  useNodesState, useEdgesState, addEdge, Position, Handle,
  type Node, type Edge, type Connection, MarkerType, BackgroundVariant,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Key, Link } from 'lucide-react';

/* ─── types ──────────────────────────────────────────────────────────────── */
interface Col  { name: string; type: string; nullable: boolean; isPk: boolean; }
interface Tbl  { name: string; columns: Col[]; }
interface Rel  { from_table: string; from_column: string; to_table: string; to_column: string; }
interface SchemaData { tables: Tbl[]; relations: Rel[]; }

/* ─── type colours ───────────────────────────────────────────────────────── */
const TYPE_COLOR: Record<string, string> = {
  integer: '#a78bfa', bigint: '#a78bfa', serial: '#a78bfa',
  text: '#60a5fa', character: '#60a5fa',
  'timestamp without time zone': '#f87171', timestamp: '#f87171', date: '#f87171',
  boolean: '#34d399',
  numeric: '#fb923c', double: '#fb923c',
  jsonb: '#94a3b8', json: '#94a3b8',
};
function typeColor(t: string) {
  const lower = t.toLowerCase();
  for (const [k, v] of Object.entries(TYPE_COLOR)) if (lower.startsWith(k)) return v;
  return '#94a3b8';
}
function shortType(t: string) {
  const m: Record<string,string> = {
    'timestamp without time zone': 'timestamp',
    'character varying': 'varchar',
    'double precision': 'float8',
    'integer': 'int',
    'bigint': 'int8',
  };
  return m[t.toLowerCase()] ?? t;
}

/* ─── Custom Table Node ──────────────────────────────────────────────────── */
const SYSTEM = new Set(['users','roles','reports','report_runs','report_assignments']);

function TableNode({ data }: { data: { table: Tbl; relations: Rel[] } }) {
  const { table, relations } = data;
  const isSystem = SYSTEM.has(table.name);
  const hasFkIn  = relations.some(r => r.to_table   === table.name);
  const hasFkOut = relations.some(r => r.from_table  === table.name);

  return (
    <div className="min-w-[200px] max-w-[260px] rounded-xl border border-border bg-card shadow-lg overflow-hidden text-xs font-sans select-none">
      {/* target handle (top) */}
      {hasFkIn && <Handle type="target" position={Position.Top} style={{ background: '#10b981', width: 8, height: 8 }} />}

      {/* Header */}
      <div className={`px-3 py-2 flex items-center gap-2 font-bold text-sm border-b border-border ${isSystem ? 'bg-amber-50' : 'bg-primary/5'}`}>
        <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 text-white text-[10px] font-black ${isSystem ? 'bg-amber-500' : 'bg-primary'}`}>
          T
        </div>
        <span className="truncate font-mono text-foreground">{table.name}</span>
        {isSystem && <span className="ml-auto text-[9px] bg-amber-100 text-amber-700 px-1 rounded font-medium">sys</span>}
      </div>

      {/* Columns */}
      <div className="divide-y divide-border/50">
        {table.columns.map(col => (
          <div key={col.name} className="flex items-center gap-2 px-3 py-1.5 hover:bg-muted/40 transition-colors">
            <span style={{ color: typeColor(col.type) }} className="text-[9px] font-bold uppercase tracking-wide w-14 shrink-0 truncate">
              {col.isPk ? '🔑' : ''}{shortType(col.type)}
            </span>
            <span className={`flex-1 truncate font-mono ${col.isPk ? 'font-bold text-primary' : 'text-foreground/80'}`}>
              {col.name}
            </span>
            {col.nullable && <span className="text-muted-foreground/50 text-[9px]">?</span>}
          </div>
        ))}
      </div>

      {/* source handle (bottom) */}
      {hasFkOut && <Handle type="source" position={Position.Bottom} style={{ background: '#6366f1', width: 8, height: 8 }} />}
    </div>
  );
}

const nodeTypes = { tableNode: TableNode };

/* ─── Auto-layout helper ─────────────────────────────────────────────────── */
const COL_W = 280, ROW_H = 320, COLS = 4;

function buildGraph(schema: SchemaData) {
  const nodes: Node[] = schema.tables.map((table, i) => ({
    id:       table.name,
    type:     'tableNode',
    position: { x: (i % COLS) * COL_W + 40, y: Math.floor(i / COLS) * ROW_H + 40 },
    data:     { table, relations: schema.relations },
  }));

  const edgeMap = new Map<string, Edge>();
  for (const rel of schema.relations) {
    const key = `${rel.from_table}→${rel.to_table}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, {
        id:           `${rel.from_table}-${rel.from_column}-${rel.to_table}-${rel.to_column}`,
        source:       rel.from_table,
        target:       rel.to_table,
        label:        `${rel.from_column} → ${rel.to_column}`,
        labelStyle:   { fontSize: 9, fill: '#64748b' },
        labelBgStyle: { fill: '#f8fafc', fillOpacity: 0.9 },
        style:        { stroke: '#10b981', strokeWidth: 1.5 },
        markerEnd:    { type: MarkerType.ArrowClosed, color: '#10b981', width: 14, height: 14 },
        animated:     false,
        type:         'smoothstep',
      });
    }
  }

  return { nodes, edges: [...edgeMap.values()] };
}

/* ─── Inner component (needs ReactFlowProvider ctx) ─────────────────────── */
function ERDInner({ schema }: { schema: SchemaData }) {
  const { nodes: initNodes, edges: initEdges } = useMemo(() => buildGraph(schema), [schema]);
  const [nodes, setNodes, onNodesChange] = useNodesState(initNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initEdges);

  // Reset when schema changes
  useEffect(() => {
    const g = buildGraph(schema);
    setNodes(g.nodes);
    setEdges(g.edges);
  }, [schema]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      minZoom={0.15}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#e2e8f0" />
      <Controls showInteractive={false} className="!border-border !shadow-md !rounded-xl overflow-hidden" />
      <MiniMap
        nodeColor={n => SYSTEM.has(n.id) ? '#f59e0b' : '#10b981'}
        maskColor="rgba(248,250,252,0.8)"
        className="!border-border !shadow-md !rounded-xl"
        style={{ width: 160, height: 100 }}
      />
    </ReactFlow>
  );
}

/* ─── Public component ───────────────────────────────────────────────────── */
const SYSTEM_SET = new Set([
  'users','roles','reports','report_runs','report_assignments',
  'smtp_settings','activity_logs',
]);

interface Props { schema: SchemaData; showSystem?: boolean; }

export function SchemaERD({ schema, showSystem = false }: Props) {
  // Filter tables and relations based on showSystem toggle
  const filtered = useMemo<SchemaData>(() => {
    if (showSystem) return schema;
    const tables    = schema.tables.filter(t => !SYSTEM_SET.has(t.name));
    const tableNames = new Set(tables.map(t => t.name));
    const relations  = schema.relations.filter(
      r => tableNames.has(r.from_table) && tableNames.has(r.to_table)
    );
    return { tables, relations };
  }, [schema, showSystem]);

  const tableCount    = filtered.tables.length;
  const relationCount = filtered.relations.length;
  const hiddenCount   = schema.tables.length - tableCount;

  return (
    <div className="flex flex-col h-full">
      {/* Legend bar */}
      <div className="flex items-center gap-4 px-4 py-2 bg-muted/30 border-b border-border text-xs text-muted-foreground shrink-0">
        {showSystem && (
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-3 rounded bg-amber-500" /> Tabel Sistem
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded bg-primary" /> Tabel Kustom
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-5 h-px bg-emerald-500" style={{ borderTop: '2px solid #10b981' }} />
          <span>Foreign Key</span>
        </div>
        {!showSystem && hiddenCount > 0 && (
          <div className="flex items-center gap-1 text-amber-600/70">
            <span className="font-medium">{hiddenCount} tabel sistem disembunyikan</span>
          </div>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span className="font-semibold text-foreground">{tableCount} tabel</span>
          <span>·</span>
          <span className="font-semibold text-foreground">{relationCount} relasi</span>
        </div>
      </div>

      {/* React Flow canvas */}
      <div className="flex-1 relative">
        <ReactFlowProvider>
          <ERDInner schema={filtered} />
        </ReactFlowProvider>
      </div>
    </div>
  );
}
