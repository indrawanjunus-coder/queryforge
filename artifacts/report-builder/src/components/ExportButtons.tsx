import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Props {
  columns: string[];
  rows: Record<string, unknown>[];
  filename?: string;
}

export function ExportButtons({ columns, rows, filename = 'report' }: Props) {
  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);

  const exportExcel = async () => {
    setExporting('excel');
    try {
      const wsData = [columns, ...rows.map(r => columns.map(c => r[c] ?? ''))];
      const ws  = XLSX.utils.aoa_to_sheet(wsData);
      const wb  = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      // Auto column widths
      const colWidths = columns.map((col, i) => ({
        wch: Math.max(col.length, ...rows.map(r => String(r[col] ?? '').length), 8)
      }));
      ws['!cols'] = colWidths;
      XLSX.writeFile(wb, `${filename}.xlsx`);
    } finally {
      setExporting(null);
    }
  };

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'mm' });

      // Title
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text(filename, 14, 16);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(120);
      doc.text(`Diekspor: ${new Date().toLocaleString('id-ID')} • ${rows.length} baris`, 14, 22);
      doc.setTextColor(0);

      autoTable(doc, {
        head:       [columns],
        body:       rows.map(r => columns.map(c => String(r[c] ?? ''))),
        startY:     27,
        styles:     { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
        headStyles: { fillColor: [16, 185, 129], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [245, 250, 248] },
        margin: { left: 14, right: 14 },
      });

      doc.save(`${filename}.pdf`);
    } finally {
      setExporting(null);
    }
  };

  if (!rows.length) return null;

  return (
    <div className="flex gap-2">
      <button
        onClick={exportExcel}
        disabled={!!exporting}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-300 text-emerald-700 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-all disabled:opacity-60"
      >
        {exporting === 'excel' ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
        Excel
      </button>
      <button
        onClick={exportPdf}
        disabled={!!exporting}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-red-300 text-red-700 bg-red-50 rounded-lg hover:bg-red-100 transition-all disabled:opacity-60"
      >
        {exporting === 'pdf' ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
        PDF
      </button>
    </div>
  );
}
