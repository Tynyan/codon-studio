import { describe, expect, it } from 'vitest';
import fixture from '../data/validation.json';
import { GENE_BY_ID } from '../data/catalog';
import { ORTHOLOGS, alignPair } from './evolution';
import { CODON_TO_AA, analyzeEdit, codonUsageStats, gcContent, proteinStats } from './genetics';
import type { SequenceEdit } from '../types';

describe(`independent ${fixture.referenceSoftware} fixtures`,()=>{
  it('matches all 64 standard codon assignments',()=>expect(CODON_TO_AA).toEqual(fixture.codons));
  for (const expected of fixture.genes) {
    it(`matches ${expected.id} translation, GC, GC3, weighted CAI, and GRAVY`,()=>{
      const gene=GENE_BY_ID[expected.id];
      const codons=codonUsageStats(gene.sequence);
      expect(gene.protein).toBe(expected.protein);
      expect(gcContent(gene.sequence)).toBeCloseTo(expected.gc,10);
      expect(codons.gc3).toBeCloseTo(expected.gc3,10);
      expect(codons.cai).toBeCloseTo(expected.cai,10);
      const stats=proteinStats(gene.protein);
      expect(stats.gravy).toBeCloseTo(expected.gravy,10);
      expect(Math.abs(stats.mass-expected.massDa)).toBeLessThan(fixture.massToleranceDa);
    });
  }
  it('matches Biopython optimal scores for all 21 pairs of HBB homologs',()=>{
    for(const pair of fixture.pairwise) {
      const a=ORTHOLOGS.find(x=>x.id===pair.a)!;
      const b=ORTHOLOGS.find(x=>x.id===pair.b)!;
      expect(alignPair(a.sequence,b.sequence).score).toBeCloseTo(pair.score,10);
    }
  });
  it('reproduces the exact first-stop protein for all 9 independent variant cases',()=>{
    for(const v of fixture.variants) expect(analyzeEdit(GENE_BY_ID[v.gene].sequence,v.edit as SequenceEdit).altProtein).toBe(v.protein);
  });
});
