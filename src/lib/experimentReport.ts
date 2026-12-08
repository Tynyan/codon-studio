import { ANALYSIS_VERSION, escapeHtml, hashSequence } from './report';
import { compareExperiment, parseExperiment, type Experiment } from './experiments';

export async function createExperimentReport(experiment: Experiment) {
  return { format: 'codon-studio-experiment' as const, reportVersion: 1 as const,
    software: { name: 'Codon Studio', version: ANALYSIS_VERSION }, exportedAt: new Date().toISOString(),
    referenceSha256: await hashSequence(experiment.reference.sequence), experiment,
    parameters: { geneticCode: 1, frame: '+1', stop: 'first in-frame stop', cases: 'independent edits of one fixed reference',
      pH: 7.4, mass: 'unmodified linear peptide; free amino-acid masses minus peptide-bond water',
      difference: 'common prefix and suffix; no HGVS normalization or multiple alignment' },
    comparison: compareExperiment(experiment),
    limitations: ['结果描述给定 CDS 在标准密码表下的翻译及理论性质，不含剪接、RNA 降解和翻译后修饰。',
      '首次终止位置为当前阅读框的密码子序号；无终止表示给定片段内未找到，不代表完整产物。',
      '蛋白差异区采用共同前后缀定位，不进行临床分级或标准 HGVS 蛋白命名。',
      '理化性质变化大小不能直接判断致病性，实验记录中的观察由使用者自行填写。'] };
}
export type ExperimentReport = Awaited<ReturnType<typeof createExperimentReport>>;

export async function importExperimentReport(input: string): Promise<Experiment> {
  if (input.length > 1_000_000) throw new Error('文件超过1 MB，请导入由本平台导出的实验 JSON。');
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(input) as Record<string, unknown>; } catch { throw new Error('无法读取 JSON 文件。'); }
  if (!parsed || parsed.format !== 'codon-studio-experiment' || parsed.reportVersion !== 1) throw new Error('请选择“对比实验”导出的 JSON，而不是单次分析报告。');
  const experiment = parseExperiment(parsed.experiment);
  if (await hashSequence(experiment.reference.sequence) !== parsed.referenceSha256) throw new Error('参考序列校验不一致，未恢复此文件。');
  // Imported cached results are intentionally ignored. All outputs are recomputed.
  return experiment;
}

const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
export function experimentHtml(report: ExperimentReport): string {
  const e = escapeHtml;
  const { experiment: exp, comparison: c } = report;
  const rows = [
    `<tr><th>参考序列</th><td>Reference</td><td>${c.referenceStats.length}</td><td>0</td><td>${c.referenceStopCodon ?? '片段内未找到'}</td><td>${c.referenceStats.mass.toFixed(3)}</td><td>${c.referenceStats.pI.toFixed(4)}</td><td>${c.referenceStats.gravy.toFixed(6)}</td></tr>`,
    ...c.results.map(r => `<tr><th>${e(r.name)}</th><td>${e(r.classification)}</td><td>${r.stats.length}</td><td>${signed(r.delta.length)}</td><td>${r.firstStopCodon ?? '片段内未找到'}</td><td>${r.stats.mass.toFixed(3)}</td><td>${r.stats.pI.toFixed(4)}</td><td>${r.stats.gravy.toFixed(6)}</td></tr>`),
  ];
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(exp.name)}</title>
  <style>body{font:15px/1.8 system-ui,sans-serif;color:#183b36;max-width:1080px;margin:40px auto;padding:24px}h1{font-size:30px}h2{margin-top:32px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:10px;border-bottom:1px solid #cddbd8}thead{background:#edf4f0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.8 monospace;background:#f3f6f4;padding:16px}.note{white-space:pre-wrap}small{color:#526b66}section{break-inside:avoid}a{color:inherit}@media print{body{margin:0;padding:0;font-size:11px}table{font-size:9px}th,td{padding:6px}h2{break-after:avoid}tr{break-inside:avoid}}</style>
  <small>CODON STUDIO / COMPARATIVE EXPERIMENT / ${e(report.software.version)}</small><h1>${e(exp.name)}</h1>
  <p>${e(exp.reference.displayName)}，${e(exp.reference.accession)}，${exp.reference.sequence.length} bp。各方案独立编辑同一参考序列，统一使用 +1 阅读框。</p>
  <h2>实验问题</h2><p class="note">${e(exp.question || '未填写')}</p>
  <h2>对比结果</h2><table><thead><tr><th>方案</th><th>类别</th><th>长度 / aa</th><th>Δ长度</th><th>首终止密码子</th><th>质量 / Da</th><th>pI</th><th>GRAVY</th></tr></thead><tbody>${rows.join('')}</tbody></table>
  <h2>观察与解释</h2><p class="note">${e(exp.notes || '未填写观察记录。')}</p>
  <h2>序列与编辑</h2><h3>参考 DNA（5′→3′）</h3><pre>${e(exp.reference.sequence)}</pre><h3>参考蛋白</h3><pre>${e(c.referenceProtein || '空肽链')}</pre>
  ${c.results.map(r => `<section><h3>${e(r.name)}：${e(r.label)}</h3><pre>${e(JSON.stringify(r.edit))}</pre><p>${r.difference.identical ? '蛋白序列与参考完全相同。' : `共同前缀 ${r.difference.prefixLength} aa，共同后缀 ${r.difference.suffixLength} aa；首个差异定位 ${r.difference.firstChanged}。`}</p><pre>${e(r.protein || '首次终止前无氨基酸')}</pre></section>`).join('')}
  <h2>复算信息</h2><pre>${e(JSON.stringify(report.parameters, null, 2))}</pre>
  <p>参考序列 SHA-256：<br><code>${e(report.referenceSha256)}</code></p><p>来源：${e(exp.reference.sourceUrl || '用户提供的序列')}<br>创建：${e(exp.createdAt)}<br>更新：${e(exp.updatedAt)}<br>导出：${e(report.exportedAt)}</p>
  <h2>解释边界</h2><ul>${report.limitations.map(text => `<li>${e(text)}</li>`).join('')}</ul><small>本报告可离线阅读；使用浏览器打印可另存为 PDF。JSON 保存输入，恢复时会重新计算结果。</small></html>`;
}

export function experimentCsv(report: ExperimentReport): string {
  const cell = (value: string | number | null) => {
    const text = value === null ? '' : String(value);
    return `"${(typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
  };
  const c = report.comparison;
  const rows: Array<Array<string | number | null>> = [
    ['experiment', 'accession', 'scenario', 'edit', 'classification', 'protein_aa', 'delta_aa', 'first_stop_codon', 'mass_Da', 'pI', 'GRAVY', 'charge_pH7.4'],
    [report.experiment.name, report.experiment.reference.accession, 'Reference', '', 'reference', c.referenceStats.length, 0, c.referenceStopCodon, c.referenceStats.mass, c.referenceStats.pI, c.referenceStats.gravy, c.referenceStats.charge],
    ...c.results.map(r => [report.experiment.name, report.experiment.reference.accession, r.name, r.label, r.kind, r.stats.length, r.delta.length, r.firstStopCodon, r.stats.mass, r.stats.pI, r.stats.gravy, r.stats.charge]),
  ];
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export async function downloadExperiment(experiment: Experiment, format: 'json' | 'html' | 'csv'): Promise<void> {
  const report = await createExperimentReport(experiment);
  const content = format === 'json' ? JSON.stringify(report, null, 2) : format === 'html' ? experimentHtml(report) : experimentCsv(report);
  const mime = format === 'json' ? 'application/json' : format === 'html' ? 'text/html' : 'text/csv';
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a'); a.href = url;
  a.download = `codon-experiment-${experiment.reference.symbol.replace(/[^A-Za-z0-9_-]/g, '_')}.${format}`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
