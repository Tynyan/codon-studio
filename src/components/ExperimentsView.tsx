import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowDownToLine, ArrowRight, BookOpen, Check, ChevronDown, Dna, FileJson, FlaskConical, FolderOpen, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { GENE_BY_ID } from '../data/catalog';
import { analyzeEdit, classifyMutation, proteinFromCds } from '../lib/genetics';
import { compareExperiment, editLabel, LESSONS, MAX_CASES, type Comparison, type Experiment } from '../lib/experiments';
import { downloadExperiment, importExperimentReport } from '../lib/experimentReport';
import type { ExperimentWorkspace } from '../hooks/useExperiments';
import type { SequenceEdit } from '../types';
import { Modal } from './Modal';
import { Badge, Panel, Segmented } from './ui';
import { cx } from '../lib/cx';

const COLORS = ['#c8ff5e', '#6ad7ff', '#ff8ba0', '#b7a4ff', '#ffd36e', '#77e6b2'];
const signed = (n: number, digits = 0) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`;
const clip = (text: string) => text.length > 24 ? `${text.slice(0, 12)}…${text.slice(-8)} (${text.length} aa)` : text;
const errorText = (e: unknown) => e instanceof Error ? e.message : '操作未完成，请重试。';

export function ExperimentsView({ workspace }: { workspace: ExperimentWorkspace }) {
  const { active: exp } = workspace;
  const { reference, cases } = exp;
  const comparison = useMemo(() => compareExperiment({ reference, cases }), [reference, cases]);
  const [selected, setSelected] = useState(exp.cases.at(-1)?.id ?? 'reference');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [message, setMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [undo, setUndo] = useState<Experiment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = comparison.results.find(item => item.id === selected) ?? null;
  const currentColor = COLORS[Math.max(0, comparison.results.findIndex(item => item.id === selected))];
  const lesson = LESSONS.find(item => item.id === exp.templateId);
  const act = (action: () => void) => { try { action(); setMessage(''); } catch (e) { setMessage(errorText(e)); } };
  const exportAs = async (format: 'json' | 'html' | 'csv') => {
    setExporting(true);
    try { await downloadExperiment(exp, format); setMessage(`${format.toUpperCase()} 已导出。${format === 'json' ? '可在“导入实验”中恢复并重新计算。' : format === 'html' ? '可离线阅读并通过浏览器打印为 PDF。' : '可使用电子表格汇总。'}`); }
    catch (e) { setMessage(errorText(e)); }
    finally { setExporting(false); }
  };
  const importFile = async (file: File) => {
    try {
      if (file.size > 1_000_000) throw new Error('实验文件不能超过1 MB。');
      const imported = await importExperimentReport(await file.text());
      workspace.restore(imported); setMessage('实验已恢复，结果按导入的输入重新计算。');
    } catch (e) { setMessage(e instanceof DOMException && ['NotFoundError', 'NotReadableError'].includes(e.name)
      ? '文件暂时不可读取，请等待下载完成后重新选择本地实验 JSON。' : errorText(e)); }
  };

  return <div className="view view--experiments">
    <header className="experiment-hero">
      <div>
        <div className="eyebrow"><span className="eyebrow-mark"/>COMPARATIVE EXPERIMENTS <span className="experiment-edition">LAB NOTES / 02</span></div>
        <h1>Small edits.<br/><em>Different outcomes.</em></h1>
        <p>把几种变化放在同一条参考序列上。<br className="experiment-hero-break"/>从一个碱基，看到一条肽链的不同结局。</p>
      </div>
      <div className="experiment-sample-seal">
        <div className="experiment-seal-orbit" aria-hidden="true"><Dna size={54} strokeWidth={1}/></div>
        <div><span>FIXED REFERENCE</span><strong>{exp.reference.symbol}</strong><small>{exp.reference.accession}</small></div>
        <p>{exp.reference.sequence.length.toLocaleString()} bp <span>→</span> {comparison.referenceStats.length.toLocaleString()} aa</p>
      </div>
    </header>

    <div className="experiment-starters">
      {LESSONS.map((item, i) => <button type="button" key={item.id} className={cx('experiment-starter', exp.templateId === item.id && 'is-active')}
        onClick={() => act(() => workspace.openLesson(item.id))}>
        <span className="experiment-starter-index">0{i + 1}</span><span><small>{item.gene} / 示范实验</small><strong>{item.title}</strong><em>{item.summary}</em></span><ArrowRight size={18}/>
      </button>)}
    </div>

    <div className="experiment-toolbar">
      <div className="experiment-library"><FolderOpen size={15}/><select aria-label="切换实验" value={exp.id} onChange={e => workspace.select(e.target.value)}>
        {workspace.notebook.experiments.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select><ChevronDown size={13}/></div>
      <div className="experiment-toolbar-actions">
        <button type="button" className="ghost-button" onClick={() => act(workspace.start)}><Plus size={14}/>新建当前基因实验</button>
        <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}><FileJson size={14}/>导入实验</button>
        <button type="button" className="icon-button" aria-label="移除此实验" title="移除此实验（可撤销）" onClick={() => { setUndo(workspace.removeActive()); setMessage('实验已移除。'); }}><Trash2 size={15}/></button>
      </div>
      <input ref={fileRef} type="file" accept=".json,application/json" className="experiment-file-input" aria-label="导入实验 JSON"
        onChange={e => { const file = e.target.files?.[0]; if (file) void importFile(file); e.target.value = ''; }}/>
    </div>

    <section className="experiment-notebook-heading">
      <div><span className="panel-kicker">EXPERIMENT NOTEBOOK</span>
        <input aria-label="实验名称" key={`${exp.id}-${exp.name}`} defaultValue={exp.name} maxLength={100} title="编辑实验名称，离开输入框后保存"
          onBlur={e => { const name = e.target.value.trim(); if (name && name !== exp.name) workspace.update({ name }); else e.target.value = exp.name; }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>
        <p>{exp.reference.displayName} <span>/</span> +1 阅读框 <span>/</span> 每个方案独立编辑参考序列</p>
      </div>
      <div className={cx('experiment-save-status', /无法|未能/.test(workspace.storageMessage) && 'has-error')}><Check size={13}/>{workspace.storageMessage}</div>
    </section>

    {(message || undo) && <div className="experiment-notice" role="status"><span>{message}</span>{undo && <button type="button" className="mini-action" onClick={() => act(() => { workspace.restore(undo); setUndo(null); })}><RotateCcw size={13}/>撤销移除</button>}<button type="button" className="icon-button" aria-label="关闭实验提示" onClick={() => { setMessage(''); setUndo(null); }}><X size={13}/></button></div>}

    <div className="experiment-case-grid" style={{ '--case-count': Math.min(exp.cases.length + 1, 4) } as CSSProperties}>
      <button type="button" className={cx('experiment-case experiment-case--reference', !current && 'is-selected')} onClick={() => setSelected('reference')} aria-pressed={!current}>
        <span className="experiment-case-eyebrow">00 / REFERENCE <span>固定参照</span></span><strong>参考序列</strong><p>未编辑的 {exp.reference.symbol}</p>
        <div className="experiment-case-length">{comparison.referenceStats.length}<small>aa</small></div><span className="experiment-case-bottom">标准密码表 <span>+1 frame</span></span>
      </button>
      {comparison.results.map((item, i) => <button type="button" key={item.id} className={cx('experiment-case', selected === item.id && 'is-selected')}
        style={{ '--case-color': COLORS[i] } as CSSProperties} onClick={() => setSelected(item.id)} aria-pressed={selected === item.id} aria-label={`比较方案 ${item.name}`}>
        <span className="experiment-case-eyebrow">0{i + 1} / VARIANT <span>{item.classification}</span></span><strong>{item.name}</strong><p>{item.label}</p>
        <div className="experiment-case-length">{item.stats.length}<small>aa</small><em>{signed(item.delta.length)} aa</em></div>
        <span className="experiment-case-bottom">{item.difference.identical ? '蛋白序列相同' : `差异起点 ${item.difference.firstChanged}`}<span>查看证据 <ArrowRight size={12}/></span></span>
      </button>)}
    </div>

    <div className="experiment-add-row"><p><i/>参考序列保持不变。点击方案，联动查看下方的序列与结果。</p>
      <button type="button" className="primary-button" disabled={exp.cases.length >= MAX_CASES} onClick={() => { setEditorKey(k => k + 1); setEditorOpen(true); }}><Plus size={15}/>添加对照方案 <span>{exp.cases.length}/{MAX_CASES}</span></button>
    </div>

    <div className="experiment-evidence-grid">
      <Panel className="experiment-protein-panel" kicker="TRANSLATED PRODUCTS" title="一条参考，不同结局" action={<Badge tone="muted">首次同框终止前</Badge>}>
        <ProteinTracks comparison={comparison} selected={current?.id ?? 'reference'} onSelect={setSelected}/>
        <div className="experiment-track-foot"><span><i/>长度按同一尺度显示</span><span>末端标记为当前片段的首次终止</span></div>
      </Panel>
      <Panel className="experiment-question-panel" kicker="A QUESTION TO TEST" title="这次实验想弄清什么？" action={<FlaskConical size={17}/> }>
        <textarea aria-label="实验问题" value={exp.question} maxLength={500} onChange={e => workspace.update({ question: e.target.value })} placeholder="写下你准备比较的问题，例如：整码缺失与移码会怎样改变肽链？" rows={3}/>
        {lesson && <details className="experiment-lesson-note"><summary><BookOpen size={14}/>示范案例解读<ChevronDown size={13}/></summary><p>{lesson.explanation}</p></details>}
        <p className="experiment-question-hint">对照可观察的结果，再写下解释。指标变化不等于功能或致病性判断。</p>
      </Panel>
    </div>

    <Panel className="experiment-detail" kicker="FOLLOW THE CHANGE" title={current ? current.name : '参考序列'}
      action={current ? <button type="button" className="mini-action" aria-label={`移除方案 ${current.name}`} onClick={() => { workspace.removeCase(current.id); setSelected('reference'); }}><Trash2 size={13}/>移除方案</button> : <Badge tone="muted">未编辑</Badge>}>
      {current ? <>
        <div className="experiment-detail-caption"><Badge tone="cyan">{current.classification}</Badge><code>{current.label}</code><span>参考坐标 c.{current.context.start}–{current.context.end}</span></div>
        <div className="experiment-sequence-pair">
          <div><span>参考 DNA</span><code><span>{current.context.left}</span><mark className="is-removed">{current.context.removed || '·'}</mark><span>{current.context.right}</span></code></div>
          <div><span>编辑后片段</span><code><span>{current.context.left}</span><mark className="is-added">{current.context.inserted || '—'}</mark><span>{current.context.right}</span></code></div>
        </div>
        <div className="experiment-protein-diff" style={{ '--case-color': currentColor } as CSSProperties}>
          <div className="experiment-diff-label"><Dna size={16}/><strong>{current.difference.identical ? '蛋白序列完全相同' : `从第 ${current.difference.firstChanged} 个残基位置开始出现差异`}</strong><span>{current.stats.length} aa</span></div>
          {current.difference.identical ? <p>核苷酸发生变化，首终止前的氨基酸序列保持一致。</p> : <>
            <div><span>参考肽段</span><code>{current.difference.leftContext}<mark className="is-removed">{clip(current.difference.refChanged) || '—'}</mark>{current.difference.rightContext}</code></div>
            <div><span>方案肽段</span><code>{current.difference.leftContext}<mark className="is-added">{clip(current.difference.altChanged) || '—'}</mark>{current.difference.rightContext}</code></div>
            <p>按相同前缀与后缀定位差异区；显示其邻近片段，长差异区省略中间残基。此处不是多序列比对或 HGVS 命名。</p>
          </>}
        </div>
        <div className="experiment-selected-facts"><div><span>蛋白长度变化</span><strong>{signed(current.delta.length)} <small>aa</small></strong></div><div><span>首次终止密码子</span><strong>{current.firstStopCodon ?? '未找到'}</strong></div><div><span>ΔGRAVY</span><strong>{signed(current.delta.gravy, 6)}</strong></div><div><span>Δ净电荷 @7.4</span><strong>{signed(current.delta.charge, 4)}</strong></div></div>
      </> : <div className="experiment-reference-detail"><Dna size={28}/><p>所有方案都以这条 {exp.reference.sequence.length.toLocaleString()} bp 序列为参照。选择上方任一方案，可以检查对应的 DNA 编辑、蛋白差异与首次终止位置。</p><code>{exp.reference.sequence.slice(0, 48)}{exp.reference.sequence.length > 48 ? '…' : ''}</code></div>}
    </Panel>

    <Panel className="experiment-matrix-panel" kicker="SAME CONDITIONS, SHARED REFERENCE" title="把结果放在一起" action={<Badge tone="muted">未修饰线性肽链</Badge>}>
      <div className="experiment-table-scroll"><table className="experiment-matrix"><thead><tr><th>分析方案</th><th>长度 / aa</th><th>Δ长度</th><th>首终止密码子</th><th>质量 / Da</th><th>理论 pI</th><th>GRAVY</th></tr></thead><tbody>
        <tr className={!current ? 'is-selected' : ''}><th><button type="button" onClick={() => setSelected('reference')}>参考序列</button></th><td>{comparison.referenceStats.length}</td><td>0</td><td>{comparison.referenceStopCodon ?? '未找到'}</td><td>{comparison.referenceStats.mass.toFixed(3)}</td><td>{comparison.referenceStats.pI.toFixed(4)}</td><td>{comparison.referenceStats.gravy.toFixed(6)}</td></tr>
        {comparison.results.map((r, i) => <tr key={r.id} className={selected === r.id ? 'is-selected' : ''}><th><button type="button" onClick={() => setSelected(r.id)}><i style={{ background: COLORS[i] }}/>{r.name}</button></th><td>{r.stats.length}</td><td>{signed(r.delta.length)}</td><td>{r.firstStopCodon ?? '未找到'}</td><td>{r.stats.mass.toFixed(3)}</td><td>{r.stats.pI.toFixed(4)}</td><td>{r.stats.gravy.toFixed(6)}</td></tr>)}
      </tbody></table></div>
      <p className="experiment-table-note">首终止密码子为 +1 框的三联体序号，不计入肽链长度。“未找到”仅表示给定片段内没有终止；理论性质不含翻译后加工。</p>
    </Panel>

    <Panel className="experiment-observations" kicker="OBSERVE, EXPLAIN, KEEP" title="留下你的观察" action={<span className="experiment-notes-count">{exp.notes.length}/6000</span>}>
      <textarea aria-label="观察与解释" value={exp.notes} maxLength={6000} rows={4} onChange={e => workspace.update({ notes: e.target.value })}
        placeholder="例如：F508del 的蛋白只少1个残基，整体 GRAVY 变化很小。这能说明局部结构与功能不受影响吗？还需要什么证据？"/>
      <footer className="experiment-export-footer"><div><strong>保存一份完整的实验。</strong><p>JSON 可恢复，HTML 可离线阅读与打印，CSV 用于汇总。</p></div><div>
        <button type="button" className="ghost-button" disabled={exporting} onClick={() => void exportAs('csv')}>CSV</button>
        <button type="button" className="ghost-button" disabled={exporting} onClick={() => void exportAs('html')}>HTML 报告</button>
        <button type="button" className="primary-button" disabled={exporting} onClick={() => void exportAs('json')}><ArrowDownToLine size={15}/>{exporting ? '正在生成' : '导出实验 JSON'}</button>
      </div></footer>
    </Panel>
    <p className="experiment-local-footnote">实验保存在当前浏览器；清理浏览器数据会清除本地记录，JSON 可作为独立备份。每个方案为一次独立编辑，不累积应用其他方案。</p>

    <CaseEditor key={`${exp.id}-${editorKey}`} open={editorOpen} onClose={() => setEditorOpen(false)} experiment={exp}
      onAdd={(name, edit) => { const id = workspace.add(name, edit); setEditorOpen(false); setSelected(id); }}/>
  </div>;
}

function ProteinTracks({ comparison: c, selected, onSelect }: { comparison: Comparison; selected: string; onSelect: (id: string) => void }) {
  const max = Math.max(1, c.referenceStats.length, ...c.results.map(r => r.stats.length));
  const rows = [{ id: 'reference', name: '参考', length: c.referenceStats.length, stop: c.referenceStopCodon, first: null as number | null, color: '#8f9f92', delta: 0 },
    ...c.results.map((r, i) => ({ id: r.id, name: r.name, length: r.stats.length, stop: r.firstStopCodon, first: r.difference.firstChanged, color: COLORS[i]!, delta: r.delta.length }))];
  return <div className="experiment-tracks">
    <div className="experiment-track-axis"><span>0</span><span>参考 {c.referenceStats.length} aa</span></div>
    {rows.map(row => <button type="button" key={row.id} className={cx('experiment-track-row', selected === row.id && 'is-selected')} onClick={() => onSelect(row.id)} aria-label={`查看肽链 ${row.name}`}>
      <span className="experiment-track-name"><i style={{ background: row.color }}/>{row.name}</span>
      <span className="experiment-track-space"><span className="experiment-track-reference" style={{ width: `${c.referenceStats.length / max * 100}%` }}/><span className="experiment-track-bar" style={{ width: `${row.length / max * 100}%`, background: row.color }}>{row.stop !== null && <span className="experiment-stop-tip"/>}</span>
        {row.first !== null && <span className="experiment-change-pin" title={`差异位置 ${row.first}`} style={{ left: `${Math.min(row.first - 1, max) / max * 100}%`, color: row.color }}/>}</span>
      <span className="experiment-track-value">{row.length}<small>aa</small><em>{row.delta === 0 ? '—' : signed(row.delta)}</em></span>
    </button>)}
  </div>;
}

function CaseEditor({ open, onClose, experiment: exp, onAdd }: { open: boolean; onClose: () => void; experiment: Experiment; onAdd: (name: string, edit: SequenceEdit) => void }) {
  const [mode, setMode] = useState<SequenceEdit['type']>('substitution');
  const [position, setPosition] = useState(exp.reference.id === 'HBB' ? 20 : exp.reference.id === 'CFTR' ? 1521 : 1);
  const [alt, setAlt] = useState('T');
  const [length, setLength] = useState(3);
  const [inserted, setInserted] = useState('GCT');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const reference = exp.reference.sequence;
  const gene = GENE_BY_ID[exp.reference.id];
  const variants = gene?.sequence === reference ? gene.variants : [];
  const edit: SequenceEdit = mode === 'substitution' ? { type: mode, position, alt } : mode === 'deletion' ? { type: mode, position, length } : { type: mode, position, inserted };
  let preview: { classification: string; length: number } | null = null;
  let validation = '';
  try {
    const r = analyzeEdit(reference, edit);
    if (mode === 'substitution' && reference[position - 1] === alt) validation = '替换碱基与参考相同，请选择其他碱基。';
    preview = { classification: classifyMutation(r), length: r.altProteinLength };
  } catch { validation = '请检查编辑位置、长度与碱基；缺失不能超出参考序列。'; }
  const add = (label: string, candidate: SequenceEdit) => { try { onAdd(label, candidate); } catch (e) { setError(errorText(e)); } };
  return <Modal open={open} onClose={onClose} title="添加对照方案" eyebrow={`${exp.reference.symbol} / INDEPENDENT EDIT`} className="experiment-editor-modal">
    <p className="experiment-editor-lead">在固定参考序列上应用一次编辑。预览结果后，将它加入当前实验。</p>
    {variants.length > 0 && <div className="experiment-variant-presets"><span>已有案例</span>{variants.map(v => <button key={v.id} type="button" className="ghost-button" onClick={() => add(v.name, v.edit ?? { type: 'substitution', position: v.position, alt: v.alt })}>{v.name}<Plus size={12}/></button>)}</div>}
    <Segmented label="对比方案编辑类型" value={mode} onChange={value => { setMode(value); setError(''); }} options={[{ value: 'substitution', label: '碱基替换' }, { value: 'deletion', label: '缺失' }, { value: 'insertion', label: '插入' }]}/>
    <div className="experiment-editor-fields">
      <label className="field"><span className="field-label">{mode === 'insertion' ? '在第几个碱基之后插入（0 表示最前端）' : '参考碱基位置（从1开始）'}</span><input aria-label="方案编辑位置" type="number" min={mode === 'insertion' ? 0 : 1} max={reference.length} value={position} onChange={e => { setPosition(Number(e.target.value)); setError(''); }}/></label>
      {mode === 'substitution' && <label className="field"><span className="field-label">替换为 <em>参考 {reference[position - 1] ?? '—'}</em></span><select aria-label="替换碱基" value={alt} onChange={e => { setAlt(e.target.value); setError(''); }}>{['A', 'C', 'G', 'T'].map(base => <option key={base}>{base}</option>)}</select></label>}
      {mode === 'deletion' && <label className="field"><span className="field-label">缺失长度 / bp</span><input aria-label="方案缺失长度" type="number" min={1} max={reference.length} value={length} onChange={e => { setLength(Number(e.target.value)); setError(''); }}/></label>}
      {mode === 'insertion' && <label className="field"><span className="field-label">插入碱基（A / C / G / T）</span><input aria-label="方案插入序列" value={inserted} maxLength={60} onChange={e => { setInserted(e.target.value.toUpperCase().replace(/\s/g, '')); setError(''); }}/></label>}
    </div>
    <label className="field"><span className="field-label">方案名称 <em>可选</em></span><input aria-label="方案名称" value={name} maxLength={48} onChange={e => setName(e.target.value)} placeholder="例如：删除3 bp，保持读框"/></label>
    {preview && !validation && <div className="experiment-edit-preview"><Dna size={22}/><div><code>{editLabel(edit, reference)}</code><span>{preview.classification} <ArrowRight size={13}/>{preview.length} aa <small>参考 {proteinFromCds(reference).length} aa</small></span></div></div>}
    {(error || validation) && <p className="experiment-form-error" role="alert">{error || validation}</p>}
    <button type="button" className="primary-button experiment-add-submit" disabled={!!validation} onClick={() => add(name.trim() || `${mode === 'substitution' ? '替换' : mode === 'deletion' ? '缺失' : '插入'}方案 ${position}`, edit)}><Plus size={15}/>加入对比</button>
  </Modal>;
}
