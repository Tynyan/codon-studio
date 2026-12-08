"""Verify committed sequences against versioned NCBI records without replacing them.

Requires Python 3.10+ and curl. Run: python scripts/verify-sources.py
Official response bodies and a machine-readable audit go to docs/provenance/.
A mismatch fails the command and leaves the committed input sequences unchanged.
"""
import hashlib
import json
import re
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/provenance'
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi'


def sha(value):
    return hashlib.sha256(value.encode('ascii')).hexdigest()


def records(text):
    result = []
    for block in text.strip().split('>'):
        if not block.strip():
            continue
        lines = block.splitlines()
        sequence = ''.join(lines[1:]).replace(' ', '').upper()
        if not re.fullmatch('[A-Z*]+', sequence):
            raise ValueError('Response is not valid FASTA')
        result.append((lines[0], sequence))
    return result


def fetch_text(url, filename):
    response = subprocess.run(['curl.exe' if __import__('os').name == 'nt' else 'curl',
        '-4', '-sS', '--fail', '--retry', '2', '--max-time', '35', url],
        check=True, capture_output=True).stdout
    text = response.decode('utf-8')
    (OUT / filename).write_bytes(response)
    timestamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
    time.sleep(0.4)  # NCBI E-utilities: fewer than three requests per second.
    return text, {'url': url, 'responseFile': filename,
                    'responseSha256': hashlib.sha256(response).hexdigest(), 'retrievedAtUTC': timestamp}


def fetch(db, accession, kind, filename):
    text, source = fetch_text(f'{BASE}?db={db}&id={accession}&rettype={kind}&retmode=text', filename)
    parsed = records(text)
    if not text.startswith('>') or not parsed:
        raise ValueError(f'No FASTA records for {accession}')
    return parsed, source


def main():
    dna_payload = json.loads((ROOT/'src/data/sequences.json').read_text(encoding='utf-8'))
    protein_payload = json.loads((ROOT/'src/data/orthologs.json').read_text(encoding='utf-8'))
    checks = []
    for gene, record in dna_payload['sequences'].items():
        acc = record['accession']
        official, source = fetch('nuccore', acc, 'fasta_cds_na', f'{acc}.cds.fasta')
        chosen = [(h, s) for h, s in official if f'[protein_id={record["proteinAccession"]}]' in h]
        if len(chosen) != 1:
            raise ValueError(f'Expected exactly one CDS for {gene}')
        header, sequence = chosen[0]
        location = re.search(r'\[location=([^]]+)\]', header).group(1)
        expected_location = record['region'].replace(',', '').split()[-1]
        entry = {'kind': 'CDS', 'id': gene, 'accession': acc, 'proteinAccession': record['proteinAccession'],
            **source, 'officialHeader': header, 'officialLocation': location,
            'committedLocation': expected_location, 'locationMatches': location == expected_location,
            'length': len(sequence), 'committedSequenceSha256': sha(record['cds']),
            'officialSequenceSha256': sha(sequence), 'sequenceMatches': sequence == record['cds']}
        checks.append(entry)
        print(f'{gene}: sequence={entry["sequenceMatches"]}, location={entry["locationMatches"]}', flush=True)
    for record in protein_payload['species']:
        acc = record['accession']
        official, source = fetch('protein', acc, 'fasta', f'{acc}.protein.fasta')
        if len(official) != 1 or official[0][0].split()[0] != acc:
            raise ValueError(f'Unexpected protein accession: {acc}')
        header, sequence = official[0]
        entry = {'kind': 'protein', 'id': record['id'], 'accession': acc, **source,
            'officialHeader': header, 'length': len(sequence), 'committedSequenceSha256': sha(record['sequence']),
            'officialSequenceSha256': sha(sequence), 'sequenceMatches': sequence == record['sequence']}
        checks.append(entry)
        print(f'{acc}: sequence={entry["sequenceMatches"]}', flush=True)
    usage = json.loads((ROOT/'src/data/codonUsage.json').read_text(encoding='utf-8'))
    html, usage_source = fetch_text('https://www.kazusa.or.jp/codon/cgi-bin/showcodon.cgi?species=9606&aa=1&style=N', 'kazusa-human.html')
    block = re.search(r'<PRE>(.*?)</PRE>', html, re.S | re.I)
    if not block:
        raise ValueError('Kazusa codon table missing')
    pattern = r'([ACGU]{3})\s+([A-Z*])\s+([\d.]+)\s+([\d.]+)\s*\(\s*(\d+)\)'
    parsed_usage = {c.replace('U', 'T'): {'aminoAcid': aa, 'fraction': float(fr),
        'perThousand': float(freq), 'count': int(n)}
        for c, aa, fr, freq, n in re.findall(pattern, block.group(1))}
    usage_matches = len(parsed_usage) == 64 and parsed_usage == usage['codons']
    dataset_matches = bool(re.search(r"93487 CDS's \(40662582 codons\)", html))
    usage_check = {**usage_source, 'codonsChecked': len(parsed_usage), 'allFieldsMatch': usage_matches,
                   'datasetSizeMatches': dataset_matches}
    passed = all(x['sequenceMatches'] and x.get('locationMatches', True) for x in checks) and usage_matches and dataset_matches
    audit = {'verifiedAtUTC': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'scope': 'Five versioned CDS and seven protein sequences; CDS locations and protein IDs checked against NCBI FASTA headers; all 64 Kazusa codon rows and dataset size.',
        'limits': 'Sequence identity does not establish orthology or variant pathogenicity. Matching the aggregate Kazusa table does not establish its suitability as a high-expression reference. Legacy snapshot date labels are not authenticated by this audit.',
        'passed': passed, 'checks': checks, 'codonUsage': usage_check}
    (OUT/'verification.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    if not passed:
        raise SystemExit('Official record mismatch; inspect verification.json. Inputs were not replaced.')
    print(f'PASS: {len(checks)} exact sequences; five exact CDS locations; 64 exact codon rows. Inputs unchanged.')


if __name__ == '__main__':
    main()
