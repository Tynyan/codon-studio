import type { Gene, SequenceEdit } from '../types';
import { analyzeGene } from './analysis';
import { analyzeEdit, applyEdit, proteinFromCds, proteinStats } from './genetics';

export const ANALYSIS_VERSION = '1.2.0';
export function createReport(gene: Gene, edit: SequenceEdit | null = null, frame = 0, label = 'Reference', createdAt = new Date().toISOString()) {
  const analysis = analyzeGene(gene);
  const edited = edit ? applyEdit(gene.sequence, edit) : gene.sequence;
  return {
    schemaVersion: '1.0', software: { name: 'Codon Studio', version: ANALYSIS_VERSION }, createdAt,
    sample: { name: gene.displayName, symbol: gene.symbol, organism: gene.organism, accession: gene.accession, proteinAccession: gene.proteinAccession,
      sourceUrl: gene.sourceUrl, region: gene.region, custom: Boolean(gene.isCustom) },
    input: { sequence: gene.sequence, coordinateSystem: 'Substitution/deletion: 1-based; insertion: after position p (0 = before first base)',
      frameOffset: frame, edit, label },
    parameters: { geneticCode: 1, termination: 'first in-frame stop', orfMinAa: 20, pH: 7.4,
      caiReference: 'Kazusa Homo sapiens: 93487 CDS / 40662582 codons; all CDS, not a selected highly expressed set',
      caiWeighting: 'per occurrence; stop codons excluded', gc3IncludesTerminalStop: true,
      proteinMass: 'free amino acid mean masses minus 18.015 Da per peptide bond; unmodified linear chain' },
    reference: { bp: analysis.length, gcPercent: analysis.gc, gc3Percent: analysis.gc3,
      cai: analysis.codon.cai, orfCount: analysis.orfs.length, protein: analysis.protein },
    result: { sequence: edited, protein: proteinFromCds(edited.slice(frame)),
      stats: proteinStats(proteinFromCds(edited.slice(frame))), mutation: edit ? analyzeEdit(gene.sequence, edit, frame) : null },
    limitations: [
      'Teaching analysis only. Physicochemical differences are not clinical pathogenicity predictions.',
      'Assumes a coding strand without introns; no splicing, post-translational processing, or 3D folding model.',
      'Alternative-frame results are hypothetical peptides. Stop-loss does not establish downstream extension without flanking sequence.',
      'Human aggregate CDS reference CAI does not measure expression; GC3 is computed over all complete triplets, including a terminal stop.',
    ],
  };
}
export type AnalysisReport = ReturnType<typeof createReport>;

export async function hashSequence(sequence: string): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(sequence));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
}
export function reportHtml(report: AnalysisReport & { sequenceSha256?: string }): string {
  const e = escapeHtml;
  const rows = [
    ['样本', report.sample.name], ['参考记录', report.sample.accession], ['分析对象', report.input.label],
    ['DNA 长度 / bp', report.reference.bp], ['GC / %', report.reference.gcPercent.toFixed(4)],
    ['GC3 / %', report.reference.gc3Percent.toFixed(4)], ['人类 CDS 参考 CAI', report.reference.cai.toFixed(6)],
    ['结果蛋白长度 / aa', report.result.stats.length], ['分子质量 / Da', report.result.stats.mass.toFixed(3)],
    ['理论 pI', report.result.stats.pI.toFixed(4)], ['GRAVY', report.result.stats.gravy.toFixed(6)],
    ['变异类别', report.result.mutation?.kind ?? 'reference'], ['软件版本', report.software.version],
    ['生成时间', report.createdAt], ['参考序列 SHA-256', report.sequenceSha256 ?? 'not supplied'],
  ];
  // No input is inserted as markup, attributes, or script. This report works offline.
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Codon Studio 分析报告</title>
  <style>body{font:15px/1.7 system-ui,sans-serif;color:#172e32;max-width:900px;margin:40px auto;padding:24px}h1{font-size:28px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #cbd5d9;padding:9px;text-align:left}th{width:35%}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 monospace;background:#f1f5f5;padding:16px}small{color:#52646a}@media print{body{margin:0;padding:0}table,pre{font-size:10px}h2{break-after:avoid}tr{break-inside:avoid}}</style>
  <h1>Codon Studio · 生物序列分析报告</h1><p>使用浏览器打印功能可另存为 PDF。此报告包含复算所需的序列、编辑和参数。</p>
  <table>${rows.map(([key,value])=>`<tr><th>${e(key)}</th><td>${e(value)}</td></tr>`).join('')}</table>
  <h2>编辑与参数</h2><pre>${e(JSON.stringify({input: {...report.input, sequence: undefined}, parameters:report.parameters},null,2))}</pre>
  <h2>参考 DNA（5′ → 3′）</h2><pre>${e(report.input.sequence)}</pre>
  <h2>编辑后 DNA</h2><pre>${e(report.result.sequence)}</pre>
  <h2>结果蛋白（首次终止前）</h2><pre>${e(report.result.protein)}</pre>
  <h2>解释边界</h2><ul>${report.limitations.map(value=>`<li>${e(value)}</li>`).join('')}</ul>
  <small>来源：${e(report.sample.sourceUrl)}。序列及分析均在本地处理。</small></html>`;
}

export function reportCsv(report: AnalysisReport): string {
  const cell = (value: unknown) => {
    const raw = String(value);
    const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ['sample','accession','label','bp','GC_percent','GC3_percent','human_reference_CAI','protein_aa','mass_Da','pI','GRAVY'];
  const values = [report.sample.name,report.sample.accession,report.input.label,report.reference.bp,report.reference.gcPercent,
    report.reference.gc3Percent,report.reference.cai,report.result.stats.length,report.result.stats.mass,report.result.stats.pI,report.result.stats.gravy];
  return '\uFEFF'+[header,values].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

export async function downloadReport(gene: Gene, edit: SequenceEdit | null, frame: number, label: string, format: 'json' | 'html' | 'csv') {
  const report = { ...createReport(gene, edit, frame, label), sequenceSha256: await hashSequence(gene.sequence) };
  const content = format === 'json' ? JSON.stringify(report,null,2) : format === 'html' ? reportHtml(report) : reportCsv(report);
  const mime = format === 'json' ? 'application/json' : format === 'html' ? 'text/html' : 'text/csv';
  const url = URL.createObjectURL(new Blob([content],{type:`${mime};charset=utf-8`}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `codon-studio-${gene.symbol.replace(/[^a-zA-Z0-9_-]/g,'_')}-${format}.${format}`;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
