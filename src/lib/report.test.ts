import { describe, expect, it } from 'vitest';
import { GENE_BY_ID } from '../data/catalog';
import { createReport, reportHtml, reportCsv, hashSequence } from './report';
import { analyzeEdit } from './genetics';

describe('reproducible exports',()=>{
  it('retains the exact canonical deletion, reference, and inputs needed for replay',()=>{
    const gene=GENE_BY_ID.CFTR;
    const report=createReport(gene,gene.variants[0].edit!,0,'F508del','2026-12-08T00:00:00Z');
    const replay=analyzeEdit(report.input.sequence,report.input.edit!);
    expect(replay.altProtein).toBe(report.result.protein);
    expect(report.result.stats.length).toBe(1479);
    expect(report.input.edit).toEqual({type:'deletion',position:1521,length:3,deleted:'CTT'});
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
  it('escapes imported names in HTML and protects CSV spreadsheet formulas',()=>{
    const report=createReport({...GENE_BY_ID.HBB,displayName:'=1+1<script>alert(1)</script>'});
    expect(reportHtml(report)).not.toContain('<script>');
    expect(reportHtml(report)).toContain('&lt;script&gt;');
    expect(reportCsv(report)).toContain('"\'=1+1');
  });
  it('hashes the exact sequence with the published SHA-256 algorithm',async()=>{
    expect(await hashSequence('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
