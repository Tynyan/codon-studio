import { useState } from 'react';
import type { Gene, SequenceEdit } from '../types';
import { GENE_BY_ID } from '../data/catalog';
import { addCase, createExperiment, loadNotebook, MAX_EXPERIMENTS, newId, saveNotebook, type Experiment, type Notebook, type ReferenceSample } from '../lib/experiments';

const browserStorage = { getItem: (key: string) => window.localStorage.getItem(key), setItem: (key: string, value: string) => window.localStorage.setItem(key, value) };

export function useExperiments(gene: Gene) {
  const [initial] = useState(() => {
    const loaded = loadNotebook(browserStorage);
    if (loaded.notebook.experiments.length) return { ...loaded, restored: true };
    const experiment = createExperiment(gene, gene.id === 'HBB' ? 'hbb' : gene.id === 'CFTR' ? 'cftr' : null);
    return { notebook: { experiments: [experiment], activeId: experiment.id }, error: loaded.error, restored: false };
  });
  const [notebook, setNotebook] = useState<Notebook>(initial.notebook);
  const [storageMessage, setStorageMessage] = useState(initial.error || (initial.restored ? '已从此浏览器恢复' : '修改后自动保存在此浏览器'));
  const active = notebook.experiments.find(item => item.id === notebook.activeId) ?? notebook.experiments[0]!;

  const commit = (next: Notebook) => {
    setNotebook(next);
    const error = saveNotebook(next, browserStorage);
    setStorageMessage(error || '已保存在此浏览器');
  };
  const replace = (experiment: Experiment) => commit({ ...notebook, experiments: notebook.experiments.map(e => e.id === experiment.id ? experiment : e) });
  const create = (reference: ReferenceSample, templateId: Experiment['templateId'] = null) => {
    if (notebook.experiments.length >= MAX_EXPERIMENTS) throw new Error('最多保留12个本地实验，请先导出并移除不需要的记录。');
    const experiment = createExperiment(reference, templateId);
    commit({ experiments: [...notebook.experiments, experiment], activeId: experiment.id });
  };
  return { notebook, active, storageMessage,
    select: (id: string) => { if (notebook.experiments.some(e => e.id === id)) commit({ ...notebook, activeId: id }); },
    update: (patch: Pick<Partial<Experiment>, 'name' | 'question' | 'notes'>) => replace({ ...active, ...patch, updatedAt: new Date().toISOString() }),
    add: (name: string, edit: SequenceEdit) => {
      const next = addCase(active, name, edit); replace(next); return next.cases.at(-1)!.id;
    },
    removeCase: (id: string) => replace({ ...active, cases: active.cases.filter(c => c.id !== id), updatedAt: new Date().toISOString() }),
    removeActive: () => {
      const removed = active;
      const rest = notebook.experiments.filter(e => e.id !== active.id);
      if (!rest.length) rest.push(createExperiment(active.reference));
      commit({ experiments: rest, activeId: rest[0]!.id });
      return removed;
    },
    restore: (experiment: Experiment) => {
      if (notebook.experiments.length >= MAX_EXPERIMENTS) throw new Error('本地实验已满，请先移除不需要的记录。');
      const restored = { ...experiment, id: newId() };
      commit({ experiments: [...notebook.experiments, restored], activeId: restored.id });
    },
    start: () => create(active.reference),
    openLesson: (id: 'hbb' | 'cftr') => {
      const existing = notebook.experiments.find(e => e.templateId === id);
      if (existing) commit({ ...notebook, activeId: existing.id });
      else create(GENE_BY_ID[id === 'hbb' ? 'HBB' : 'CFTR'], id);
    },
    capture: (reference: Gene, name: string, edit: SequenceEdit) => {
      if (active.reference.sequence === reference.sequence) replace(addCase(active, name, edit));
      else {
        if (notebook.experiments.length >= MAX_EXPERIMENTS) throw new Error('本地实验已满，请先移除不需要的记录。');
        const experiment = addCase(createExperiment(reference), name, edit);
        commit({ experiments: [...notebook.experiments, experiment], activeId: experiment.id });
      }
    },
  };
}
export type ExperimentWorkspace = ReturnType<typeof useExperiments>;
