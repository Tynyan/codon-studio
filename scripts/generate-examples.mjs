/** Generate explicitly automated examples; these are not student observations. */
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const output = resolve('docs/examples');
mkdirSync(output, { recursive: true });
try {
  const { GENE_BY_ID } = await server.ssrLoadModule('/src/data/catalog.ts');
  const { createExperiment } = await server.ssrLoadModule('/src/lib/experiments.ts');
  const { createExperimentReport, experimentHtml, experimentCsv, importExperimentReport } =
    await server.ssrLoadModule('/src/lib/experimentReport.ts');
  const checks = [];
  for (const [template, gene] of [['hbb', 'HBB'], ['cftr', 'CFTR']]) {
    const experiment = createExperiment(GENE_BY_ID[gene], template);
    experiment.name = `${gene} 自动复算示例（非学生实验记录）`;
    experiment.notes = '本文件由项目脚本自动生成，用于核对操作流程与程序结果。未填写学生个人观察，也未开展使用者或教学效果评价。';
    const report = await createExperimentReport(experiment);
    const json = JSON.stringify(report, null, 2);
    const imported = await importExperimentReport(json);
    const replay = await createExperimentReport(imported);
    const rows = report.comparison.results.map(r => ({ edit: r.label, proteinLength: r.stats.length,
      firstStopCodon: r.firstStopCodon, deltaLength: r.delta.length, deltaGravy: r.delta.gravy,
      firstChangedResidue: r.difference.firstChanged }));
    const expected = template === 'hbb' ? [147, 147, 7] : [1479, 525];
    if (rows.some((row, index) => row.proteinLength !== expected[index]) ||
        JSON.stringify(report.comparison) !== JSON.stringify(replay.comparison)) {
      throw new Error(`Example round trip failed: ${gene}`);
    }
    for (const [extension, content] of [['json', json], ['html', experimentHtml(report)], ['csv', experimentCsv(report)]]) {
      writeFileSync(resolve(output, `${template}.${extension}`), content, 'utf8');
    }
    checks.push({ gene, referenceLength: report.comparison.referenceStats.length,
      referenceSha256: report.referenceSha256, roundTripPassed: true, results: rows });
  }
  writeFileSync(resolve(output, 'verification.json'), JSON.stringify({
    generatedAtUTC: new Date().toISOString(), authorOfObservations: null,
    purpose: 'Automated demonstration, not student participation or teaching-effect evidence.', checks,
  }, null, 2) + '\n');
  console.log(JSON.stringify(checks, null, 2));
} finally {
  await server.close();
}
