# Scientific validation, version 1.2

Validation date: 2026-12-08. The inputs are the committed CDS and protein snapshots. Original baseline: `8c0f0930439f61f209803a58c9ac38616553985b`; the core corrections and comparative experiments were published in `11b8a40b60ebde9af2fb3cc41287258e8ad099f7` (1.2.0). Subsequent commits document provenance and delivery examples. GitHub Actions runs tests, lint and build before deploying Pages.

## Official input verification

`python scripts/verify-sources.py` compares the committed inputs with versioned NCBI CDS/protein records and the official Kazusa human codon table. The response bodies, exact request URLs, retrieval times, SHA-256 values and comparison results are preserved in [provenance](provenance/README.md). The legacy snapshot date label is explicitly unverified and is not reused as the date of this audit. This source check is separate from the Biopython algorithm comparison below; neither establishes clinical validity or independently proves orthology.

## Corrections

- CAI weights each codon occurrence. The reference is the Kazusa human **aggregate CDS** table, not a curated highly expressed gene set, so this is a reference-dependent codon adaptation measure rather than an expression predictor.
- Raw `translate()` retains all triplets, including `*`, for reading-frame visualization. `proteinFromCds()` stops at the **first** in-frame stop. All protein property calculations use that product.
- CFTR F508del applies `c.1521_1523delCTT`. It changes Ile507 ATC to ATT synonymously and removes Phe508. The previous TTT deletion produced the same protein in this example but a different DNA allele.
- Reverse-strand ORF sequence slicing includes the reading-frame phase offset.
- Multi-record FASTA is rejected instead of silently concatenated. Partial tails and internal stops are explained. Deletions beyond the reference and mismatching deleted bases are rejected. Insertion position means **after** that base.

## Independent reference

`scripts/validate-reference.py` uses Biopython 1.88 for the NCBI table 1 genetic code, first-stop translation, mean protein mass, GRAVY, and global pairwise alignment. A separate Python calculation computes per-occurrence CAI, GC and GC3 from the same fixed inputs. GC3 includes complete stop triplets. This checks implementation agreement, not the independent provenance of the input records.

Run with Python 3.12 and NumPy available:

```sh
python -m pip install biopython==1.88 numpy
python scripts/validate-reference.py
npm test
npm run lint
npm run build
```

The generated `src/data/validation.json` is included as a fixture. Normal JavaScript tests need no Python installation or network access.

| Check | Result |
|---|---|
| Standard codon assignments | 64/64 exact |
| Five CDS translations | Exact complete protein strings |
| GC, GC3, weighted CAI, GRAVY | Within floating-point tolerance |
| HBB homolog pairwise scores | All 21 pairs equal to Biopython; global BLOSUM62; gap open = extension = -6 |
| Edited protein products | All 9 cases exact, including nonsense and frameshift |
| Mean mass difference | Maximum 0.474 Da; required absolute difference < 1 Da |
| Automated tests | 57 passing in 5 files |

The mass tolerance is set before comparison because this project rounds free amino-acid masses to two decimal places, while Biopython uses finer constants. The actual mass differences for HBB, INS, TP53, CFTR and S are 0.1336, 0.0084, 0.0766, 0.3644 and 0.4740 Da respectively. pI is not claimed to match ProtParam: its pKa assumptions differ.

Reference variants are HbS, HbC, an HBB c.22G>T nonsense example, TP53 R175H/R248Q, S D614G/N501Y, CFTR F508del, and CFTR c.1522del. HBB c.22G>T produces 7 aa; CFTR c.1522del produces 525 aa before the first stop in the supplied sequence.

## Reproducible reports

The Comparative Experiments view exports one fixed reference and its independent variant cases as JSON, CSV and offline HTML. Its JSON imports validate the sequence SHA-256 and input structure, then recompute results; exported cached calculations are not trusted. Variant Lab also exports the actual single current edit, including custom indels, and can add it to a comparison. Reports preserve input sequences, edits, software version, date, model parameters and interpretation limits. HTML can be printed to PDF in a browser. All export processing is local.

The [practical guide](practical-guide.md) includes HBB and CFTR tasks. `node scripts/generate-examples.mjs` writes importable JSON, offline HTML, CSV and an exact-length/round-trip check to `docs/examples/`. These are explicitly automated examples, not student observations or evidence of learning gains. The [contribution statement](contributions.md) separates baseline functionality, corrections and AI assistance.

Tests replay an exported canonical edit, verify the exact resulting protein, check SHA-256 against a known vector, and ensure HTML and CSV do not interpret imported names as markup or formulas. Comparison tests additionally cover reference isolation, input snapshots, shared protein prefix/suffix boundaries, storage failures, and JSON round trips with tampered cached outputs. Browser verification confirmed observation persistence after refresh, adding a case, linked selection, comparison JSON download/import, and a 390 px mobile layout without page overflow. Small physicochemical changes are not evidence of low pathogenicity, and the seven-sequence HBB tree is a single-gene teaching example without bootstrap support.
