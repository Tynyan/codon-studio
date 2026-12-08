"""Independent reference calculations with Biopython.

pip install biopython==1.88 numpy
python scripts/validate-reference.py
Optional: --bio-path path/to/local/packages --output path/to/fixture.json
This reads the committed sequences; it does not download or overwrite them.
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--bio-path')
parser.add_argument('--output', default='src/data/validation.json')
args = parser.parse_args()
if args.bio_path:
    sys.path.insert(0, str(Path(args.bio_path).resolve()))
import Bio
from Bio.Seq import Seq
from Bio.SeqUtils import molecular_weight
from Bio.SeqUtils.ProtParam import ProteinAnalysis
from Bio.Align import PairwiseAligner, substitution_matrices
from Bio.Data import CodonTable

root = Path(__file__).resolve().parents[1]
seqs = json.loads((root/'src/data/sequences.json').read_text(encoding='utf-8'))['sequences']
orthologs = json.loads((root/'src/data/orthologs.json').read_text(encoding='utf-8'))['species']
usage = json.loads((root/'src/data/codonUsage.json').read_text(encoding='utf-8'))['codons']
table = CodonTable.unambiguous_dna_by_id[1]
synonyms = {}
for codon, aa in table.forward_table.items():
    synonyms.setdefault(aa, []).append(codon)

genes = []
for name, record in seqs.items():
    dna = record['cds']
    protein = str(Seq(dna).translate(to_stop=True))
    complete = [dna[i:i+3] for i in range(0,len(dna)-2,3)]
    sense = [c for c in complete if c not in table.stop_codons]
    weights = [usage[c]['fraction'] / max(usage[s]['fraction'] for s in synonyms[table.forward_table[c]]) for c in sense]
    genes.append({'id':name,'sha256':hashlib.sha256(dna.encode()).hexdigest(),'bp':len(dna),'protein':protein,
        'gc':100*sum(dna.count(c) for c in 'GC')/len(dna),
        'gc3':100*sum(c[2] in 'GC' for c in complete)/len(complete),
        'cai':math.exp(math.fsum(math.log(w) for w in weights)/len(weights)),
        'massDa':molecular_weight(protein,seq_type='protein'),
        'gravy':ProteinAnalysis(protein).gravy()})

aligner=PairwiseAligner()
aligner.mode='global'
aligner.substitution_matrix=substitution_matrices.load('BLOSUM62')
aligner.open_gap_score=-6
aligner.extend_gap_score=-6
pairs=[]
for i, a in enumerate(orthologs):
    for b in orthologs[i+1:]:
        pairs.append({'a':a['id'],'b':b['id'],'score':aligner.score(a['sequence'],b['sequence'])})

cases=[('HBB','HbS','substitution',20,'T'),('HBB','HbC','substitution',19,'A'),
       ('HBB','nonsense','substitution',22,'T'),('TP53','R175H','substitution',524,'A'),
       ('TP53','R248Q','substitution',743,'A'),('S','D614G','substitution',1841,'G'),
       ('S','N501Y','substitution',1501,'T'),('CFTR','F508del','deletion',1521,3),
       ('CFTR','frameshift1','deletion',1522,1)]
variants=[]
for gene, name, kind, pos, alt in cases:
    dna=seqs[gene]['cds']
    edited=dna[:pos-1]+(alt+dna[pos:] if kind=='substitution' else dna[pos-1+alt:])
    # Frameshift tails can contain an incomplete final triplet: ignore that tail.
    coding=edited[:len(edited)//3*3]
    protein=str(Seq(coding).translate(to_stop=True))
    variants.append({'gene':gene,'id':name,'edit':{'type':kind,'position':pos,**({'alt':alt} if kind=='substitution' else {'length':alt})},'protein':protein})

payload={'referenceSoftware':f'Biopython {Bio.__version__}', 'date':'2026-12-08',
    'method':'NCBI table 1, to_stop=True; Bio.SeqUtils molecular_weight; ProtParam GRAVY; PairwiseAligner global BLOSUM62, gap open=extend=-6; independent per-occurrence CAI using bundled reference',
    'massToleranceDa':1.0,'massToleranceReason':'Project constants round free amino-acid masses to 2 decimal places; Biopython uses finer masses.',
    'codons':{**table.forward_table,**{c:'*' for c in table.stop_codons}},'genes':genes,'pairwise':pairs,'variants':variants}
output=root/args.output
output.parent.mkdir(parents=True,exist_ok=True)
output.write_text(json.dumps(payload,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'Wrote {output}: {len(genes)} genes, {len(pairs)} pair scores, {len(variants)} variants, 64 codons; {payload["referenceSoftware"]}')
