import { describe, expect, it } from 'vitest';
import { GENE_BY_ID } from '../data/catalog';
import fixtures from '../data/validation.json';
import { addCase, compareExperiment, createExperiment, dnaContext, loadNotebook, NOTEBOOK_KEY, parseExperiment, proteinDifference, saveNotebook } from './experiments';
import { createExperimentReport, experimentCsv, experimentHtml, importExperimentReport } from './experimentReport';

describe('controlled variant comparisons', () => {
  it('keeps all HBB cases on the exact same reference, matching independent variant fixtures', () => {
    const experiment = createExperiment(GENE_BY_ID.HBB, 'hbb');
    const result = compareExperiment(experiment);
    expect(result.referenceStats.length).toBe(147);
    expect(result.results.map(r => r.stats.length)).toEqual([147, 147, 7]);
    expect(result.results.map(r => r.classification)).toEqual(['同义突变', '错义突变', '无义突变']);
    expect(result.results[0].protein).toBe(result.referenceProtein);
    expect(result.results[1].protein).toBe(fixtures.variants.find(v => v.id === 'HbS')!.protein);
    expect(result.results[2].protein).toBe(fixtures.variants.find(v => v.id === 'nonsense')!.protein);
    expect(result.results[2].firstStopCodon).toBe(8);
    expect(experiment.reference.sequence).toBe(GENE_BY_ID.HBB.sequence);
  });
  it('distinguishes canonical CFTR deletion from a one-base frameshift, without shifting every downstream residue', () => {
    const result = compareExperiment(createExperiment(GENE_BY_ID.CFTR, 'cftr'));
    expect(result.results.map(r => r.stats.length)).toEqual([1479, 525]);
    const deletion = result.results[0];
    expect(deletion.difference.firstChanged).toBe(508);
    expect(deletion.difference.refChanged).toBe('F');
    expect(deletion.difference.altChanged).toBe('');
    expect(deletion.difference.suffixLength).toBe(972);
    expect(deletion.context.removed).toBe('CTT');
    expect(result.results[1].protein).toBe(fixtures.variants.find(v => v.id === 'frameshift1')!.protein);
    expect(result.results[1].firstStopCodon).toBe(526);
  });
  it('takes an input snapshot instead of depending on a later sample-library change', () => {
    const input = { ...GENE_BY_ID.HBB };
    const experiment = createExperiment(input);
    input.sequence = 'ATGTAA';
    expect(experiment.reference.sequence).toBe(GENE_BY_ID.HBB.sequence);
    expect(compareExperiment(experiment).referenceStats.length).toBe(147);
  });
  it('does not count identical prefix and suffix twice when a repeated residue is removed', () => {
    expect(proteinDifference('AAAA', 'AAA')).toMatchObject({ prefixLength: 3, suffixLength: 0, refChanged: 'A', altChanged: '' });
    expect(proteinDifference('MA', 'MA')).toMatchObject({ identical: true, firstChanged: null, refChanged: '', altChanged: '' });
    expect(proteinDifference('MA', '')).toMatchObject({ prefixLength: 0, suffixLength: 0, firstChanged: 1, refChanged: 'MA' });
  });
  it('handles a stop at the first codon and an input segment without a stop', () => {
    const short = { ...GENE_BY_ID.HBB, sequence: 'TTGAAATAA' };
    const e = addCase(createExperiment(short), 'start stop', { type: 'substitution', position: 2, alt: 'A' });
    expect(compareExperiment(e).results[0]).toMatchObject({ firstStopCodon: 1, protein: '', stats: { length: 0 } });
    const noStop = compareExperiment(createExperiment({ ...short, sequence: 'ATGAAA' }));
    expect(noStop.referenceStopCodon).toBeNull();
    expect(noStop.referenceStats.length).toBe(2);
  });
  it('rejects duplicates, unchanged edits and deletion overflow', () => {
    const e = createExperiment(GENE_BY_ID.CFTR, 'cftr');
    expect(() => addCase(e, 'same deletion', { type: 'deletion', position: 1521, length: 3 })).toThrow('已在');
    expect(() => addCase(e, 'no op', { type: 'substitution', position: 1, alt: 'A' })).toThrow('没有改变');
    expect(() => addCase(e, 'overflow', { type: 'deletion', position: e.reference.sequence.length, length: 3 })).toThrow();
    expect(() => createExperiment(GENE_BY_ID.HBB, 'cftr')).toThrow();
  });
  it('represents insertion after base p including both reference boundaries', () => {
    expect(dnaContext('ATGAAA', { type: 'insertion', position: 0, inserted: 'CCC' })).toMatchObject({ left: '', right: 'ATGAAA', removed: '', inserted: 'CCC' });
    expect(dnaContext('ATGAAA', { type: 'insertion', position: 6, inserted: 'CCC' })).toMatchObject({ left: 'ATGAAA', right: '' });
  });
});

describe('persistent experiments and portable evidence', () => {
  it('restores the question, notes, input and cases exactly from local storage', () => {
    const e = { ...createExperiment(GENE_BY_ID.HBB, 'hbb'), notes: '独立观察\n第二行' };
    let value = '';
    const storage = { getItem: () => value, setItem: (key: string, next: string) => { expect(key).toBe(NOTEBOOK_KEY); value = next; } };
    const notebook = { experiments: [e], activeId: e.id };
    expect(saveNotebook(notebook, storage)).toBe('');
    expect(loadNotebook(storage)).toEqual({ notebook, error: '' });
  });
  it('reports unavailable storage and corrupt inputs instead of claiming successful persistence', () => {
    const e = createExperiment(GENE_BY_ID.HBB);
    expect(saveNotebook({ experiments: [e], activeId: e.id }, { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toContain('未能保存');
    const corrupt = '{bad json';
    let writes = 0;
    const result = loadNotebook({ getItem: () => corrupt, setItem: () => writes++ });
    expect(result.error).toContain('未覆盖'); expect(writes).toBe(0);
  });
  it('round-trips a portable JSON and recomputes outputs instead of trusting cached results', async () => {
    const e = { ...createExperiment(GENE_BY_ID.CFTR, 'cftr'), notes: '质量变化小不代表功能影响小。' };
    const report = await createExperimentReport(e);
    report.comparison.results[0].stats.length = 999;
    const imported = await importExperimentReport(JSON.stringify(report));
    expect(imported).toEqual(e);
    expect(compareExperiment(imported).results[0].stats.length).toBe(1479);
  });
  it('rejects a mismatching sequence hash, unsafe edits and unknown schema', async () => {
    const report = await createExperimentReport(createExperiment(GENE_BY_ID.HBB));
    await expect(importExperimentReport(JSON.stringify({ ...report, referenceSha256: 'wrong' }))).rejects.toThrow('校验');
    expect(() => parseExperiment({ ...report.experiment, schemaVersion: 4 })).toThrow('版本');
    expect(() => parseExperiment({ ...report.experiment, cases: [{ id: 'bad', name: 'bad', edit: { type: 'deletion', position: 440, length: 9 } }] })).toThrow();
    await expect(importExperimentReport('null')).rejects.toThrow('对比实验');
    await expect(importExperimentReport('{')).rejects.toThrow('JSON');
  });
  it('escapes user-authored observations in HTML and preserves negative numeric values in CSV', async () => {
    const e = { ...createExperiment(GENE_BY_ID.HBB, 'hbb'), name: '=1+1<script>alert(1)</script>', notes: '<img src=x onerror=alert(1)>\n继续观察' };
    const report = await createExperimentReport(e);
    const html = experimentHtml(report);
    expect(html).not.toContain('<script>'); expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img'); expect(html).toContain('继续观察');
    const csv = experimentCsv(report);
    expect(csv).toContain('"\'=1+1'); expect(csv).toContain('"-140"');
    expect(csv).not.toContain('"\'-140"');
  });
});
