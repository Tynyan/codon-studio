import type { Gene, SequenceEdit } from '../types';
import { GENE_BY_ID } from '../data/catalog';
import { analyzeEdit, applyEdit, classifyMutation, isValidSequence, proteinFromCds, proteinStats, translate, validateEdit } from './genetics';

export const NOTEBOOK_KEY = 'codon-studio:experiments:v1';
export const MAX_CASES = 6;
export const MAX_EXPERIMENTS = 12;
export type ReferenceSample = Pick<Gene, 'id' | 'symbol' | 'displayName' | 'organism' | 'accession' | 'proteinAccession' | 'region' | 'sourceUrl' | 'sequence'>;
export interface ExperimentCase { id: string; name: string; edit: SequenceEdit }
export interface Experiment {
  schemaVersion: 1;
  id: string;
  name: string;
  question: string;
  notes: string;
  reference: ReferenceSample;
  cases: ExperimentCase[];
  templateId: 'hbb' | 'cftr' | null;
  createdAt: string;
  updatedAt: string;
}
export interface Notebook { experiments: Experiment[]; activeId: string | null }
export type StorageAdapter = Pick<Storage, 'getItem' | 'setItem'>;
export const newId = () => globalThis.crypto.randomUUID();

export const LESSONS = [
  { id: 'hbb' as const, gene: 'HBB', title: '一个碱基，三种结局',
    summary: '同义、错义与提前终止，放在同一个参照下比较。',
    question: '同样只替换一个碱基，为什么有的蛋白不变，有的只变一个残基，有的却显著缩短？',
    explanation: 'c.9T>C 的 CAT→CAC 仍编码 His；HbS 的 GAG→GTG 改变一个残基；c.22G>T 将第8个密码子变为 TAG，首次终止前只剩7个残基。这里使用包含起始 Met 的参考链编号。' },
  { id: 'cftr' as const, gene: 'CFTR', title: '少一个，还是少三个？',
    summary: '比较 F508del 与单碱基缺失，观察读框与终止位置。',
    question: '为什么删除3 bp只少一个残基，删除1 bp却会改变后续翻译？整体性质变化能否说明功能影响？',
    explanation: 'c.1521_1523delCTT 跨两个密码子，Ile507 的 ATC→ATT 仍为 Ile，Phe508 缺失，蛋白为1479 aa。c.1522del 改变后续读框，在给定 CDS 内得到525 aa的首终止产物。整体平均性质无法替代局部功能证据。' },
];

export function createExperiment(gene: ReferenceSample, templateId: Experiment['templateId'] = null): Experiment {
  const template = LESSONS.find(item => item.id === templateId);
  if (template && gene.id !== template.gene) throw new Error('示范实验与参考基因不匹配。');
  const { id, symbol, displayName, organism, accession, proteinAccession, region, sourceUrl, sequence } = gene;
  const time = new Date().toISOString();
  const cases: ExperimentCase[] = templateId === 'hbb' ? [
    { id: newId(), name: '同义替换', edit: { type: 'substitution', position: 9, alt: 'C' } },
    { id: newId(), name: 'HbS · 错义', edit: { type: 'substitution', position: 20, alt: 'T' } },
    { id: newId(), name: '提前终止', edit: { type: 'substitution', position: 22, alt: 'T' } },
  ] : templateId === 'cftr' ? [
    { id: newId(), name: 'F508del · 3 bp', edit: { type: 'deletion', position: 1521, length: 3, deleted: 'CTT' } },
    { id: newId(), name: '移码缺失 · 1 bp', edit: { type: 'deletion', position: 1522, length: 1 } },
  ] : [];
  return { schemaVersion: 1, id: newId(), name: template ? `${symbol}：${template.title}` : `${displayName} 对比实验`,
    question: template?.question ?? '', notes: '', reference: { id, symbol, displayName, organism, accession, proteinAccession, region, sourceUrl, sequence },
    cases, templateId, createdAt: time, updatedAt: time };
}

/** Every case starts from the same immutable reference, never from the previous case. */
export function addCase(experiment: Experiment, name: string, edit: SequenceEdit): Experiment {
  if (experiment.cases.length >= MAX_CASES) throw new Error(`一次最多比较${MAX_CASES}个编辑方案，请移除不需要的方案后再添加。`);
  validateEdit(experiment.reference.sequence, edit);
  if (!name.trim() || name.length > 48) throw new Error('方案名称需为1～48个字符。');
  if (applyEdit(experiment.reference.sequence, edit) === experiment.reference.sequence) throw new Error('该编辑没有改变参考序列，请选择不同的碱基。');
  if (experiment.cases.some(item => JSON.stringify(normalizedEdit(item.edit)) === JSON.stringify(normalizedEdit(edit)))) throw new Error('这个编辑已在当前实验中。');
  return { ...experiment, cases: [...experiment.cases, { id: newId(), name: name.trim(), edit: { ...edit } }], updatedAt: new Date().toISOString() };
}

function normalizedEdit(edit: SequenceEdit): SequenceEdit {
  if (edit.type === 'deletion') return { type: edit.type, position: edit.position, length: edit.length };
  if (edit.type === 'substitution') return { type: edit.type, position: edit.position, alt: edit.alt };
  return { type: edit.type, position: edit.position, inserted: edit.inserted };
}

/** One contiguous difference with unchanged prefix/suffix. Not an HGVS normalizer or MSA. */
export function proteinDifference(reference: string, alternate: string) {
  let prefix = 0;
  while (prefix < Math.min(reference.length, alternate.length) && reference[prefix] === alternate[prefix]) prefix++;
  let suffix = 0;
  while (suffix < Math.min(reference.length, alternate.length) - prefix && reference[reference.length - 1 - suffix] === alternate[alternate.length - 1 - suffix]) suffix++;
  const identical = reference === alternate;
  return { identical, firstChanged: identical ? null : prefix + 1, prefixLength: prefix, suffixLength: suffix,
    refChanged: reference.slice(prefix, reference.length - suffix), altChanged: alternate.slice(prefix, alternate.length - suffix),
    leftContext: reference.slice(Math.max(0, prefix - 8), prefix), rightContext: suffix ? reference.slice(reference.length - suffix, reference.length - suffix + 8) : '' };
}

export function editLabel(edit: SequenceEdit, sequence: string): string {
  if (edit.type === 'substitution') return `c.${edit.position}${sequence[edit.position - 1]}>${edit.alt}`;
  if (edit.type === 'deletion') return edit.length === 1 ? `c.${edit.position}del` : `c.${edit.position}_${edit.position + edit.length - 1}del`;
  return `第${edit.position}位后插入 ${edit.inserted}`;
}

export function dnaContext(sequence: string, edit: SequenceEdit) {
  const start = edit.type === 'insertion' ? edit.position : edit.position - 1;
  const removed = edit.type === 'deletion' ? edit.length : edit.type === 'substitution' ? 1 : 0;
  const inserted = edit.type === 'insertion' ? edit.inserted : edit.type === 'substitution' ? edit.alt : '';
  return { start: Math.max(0, start - 12) + 1, end: Math.min(sequence.length, start + removed + 12),
    left: sequence.slice(Math.max(0, start - 12), start), right: sequence.slice(start + removed, start + removed + 12),
    removed: sequence.slice(start, start + removed), inserted };
}

export function compareExperiment(experiment: Pick<Experiment, 'reference' | 'cases'>) {
  const sequence = experiment.reference.sequence;
  const referenceProtein = proteinFromCds(sequence);
  const referenceStats = proteinStats(referenceProtein);
  const firstStop = (dna: string) => { const at = translate(dna).indexOf('*'); return at < 0 ? null : at + 1; };
  const results = experiment.cases.map(item => {
    const mutation = analyzeEdit(sequence, item.edit);
    const editedSequence = applyEdit(sequence, item.edit);
    return { ...item, label: editLabel(item.edit, sequence), kind: mutation.kind, classification: classifyMutation(mutation),
      protein: mutation.altProtein, stats: proteinStats(mutation.altProtein), firstStopCodon: firstStop(editedSequence),
      difference: proteinDifference(referenceProtein, mutation.altProtein), context: dnaContext(sequence, item.edit),
      delta: { length: mutation.altProteinLength - mutation.refProteinLength, mass: mutation.massDelta,
        gravy: mutation.hydropathyDelta, pI: mutation.pIDelta, charge: mutation.chargeDelta } };
  });
  return { referenceProtein, referenceStats, referenceStopCodon: firstStop(sequence), results };
}
export type Comparison = ReturnType<typeof compareExperiment>;

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('实验记录格式不正确。');
  return value as Record<string, unknown>;
};
function text(value: unknown, max: number, required = false): string {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error('实验记录的文本字段不合法。');
  return value;
}

/** Validate imported/persisted inputs and discard derived results; always recompute. */
export function parseExperiment(value: unknown): Experiment {
  const v = object(value);
  if (v.schemaVersion !== 1) throw new Error('不支持此实验记录版本。');
  const r = object(v.reference);
  const sequence = text(r.sequence, 20_000, true);
  if (!isValidSequence(sequence)) throw new Error('参考序列含不支持的碱基。');
  const reference: ReferenceSample = {
    id: text(r.id, 100, true), symbol: text(r.symbol, 100, true), displayName: text(r.displayName, 100, true),
    organism: text(r.organism, 200), accession: text(r.accession, 100), proteinAccession: text(r.proteinAccession, 100),
    region: text(r.region, 200), sourceUrl: text(r.sourceUrl, 500), sequence,
  };
  if (!Array.isArray(v.cases) || v.cases.length > MAX_CASES) throw new Error('实验方案数量不合法。');
  const seen = new Set<string>();
  const cases = v.cases.map(value => {
    const c = object(value); const e = object(c.edit);
    if (typeof e.position !== 'number') throw new Error('编辑位置应为整数。');
    let edit: SequenceEdit;
    if (e.type === 'substitution') edit = { type: e.type, position: e.position, alt: text(e.alt, 1, true) };
    else if (e.type === 'deletion' && typeof e.length === 'number') edit = { type: e.type, position: e.position, length: e.length,
      ...(e.deleted === undefined ? {} : { deleted: text(e.deleted, 20_000, true) }) };
    else if (e.type === 'insertion') edit = { type: e.type, position: e.position, inserted: text(e.inserted, 300, true) };
    else throw new Error('不支持的序列编辑。');
    validateEdit(sequence, edit);
    const id = text(c.id, 100, true);
    if (seen.has(id)) throw new Error('方案标识重复。');
    seen.add(id);
    return { id, name: text(c.name, 48, true), edit };
  });
  if (v.templateId !== null && v.templateId !== 'hbb' && v.templateId !== 'cftr') throw new Error('示范实验标识不合法。');
  if (v.templateId && GENE_BY_ID[v.templateId === 'hbb' ? 'HBB' : 'CFTR'].sequence !== sequence) throw new Error('示范实验的参考序列已改变。');
  for (const date of [v.createdAt, v.updatedAt]) if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) throw new Error('记录日期不合法。');
  return { schemaVersion: 1, id: text(v.id, 100, true), name: text(v.name, 100, true), question: text(v.question, 500), notes: text(v.notes, 6000),
    reference, cases, templateId: v.templateId, createdAt: v.createdAt as string, updatedAt: v.updatedAt as string };
}

export function loadNotebook(storage: StorageAdapter): { notebook: Notebook; error: string } {
  try {
    const raw = storage.getItem(NOTEBOOK_KEY);
    if (!raw) return { notebook: { experiments: [], activeId: null }, error: '' };
    if (raw.length > 2_000_000) throw new Error('记录过大。');
    const data = object(JSON.parse(raw));
    if (!Array.isArray(data.experiments) || data.experiments.length > MAX_EXPERIMENTS) throw new Error('实验数量不合法。');
    const experiments = data.experiments.map(parseExperiment);
    if (new Set(experiments.map(e => e.id)).size !== experiments.length) throw new Error('实验标识重复。');
    const activeId = experiments.some(e => e.id === data.activeId) ? data.activeId as string : experiments[0]?.id ?? null;
    return { notebook: { experiments, activeId }, error: '' };
  } catch {
    return { notebook: { experiments: [], activeId: null }, error: '本地实验暂时无法读取。原记录未覆盖，可导入此前导出的 JSON 恢复。' };
  }
}

export function saveNotebook(notebook: Notebook, storage: StorageAdapter): string {
  try { storage.setItem(NOTEBOOK_KEY, JSON.stringify(notebook)); return ''; }
  catch { return '浏览器未能保存实验，请导出 JSON 备份；当前操作仍保留在本次页面中。'; }
}
