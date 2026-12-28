import { ProjectAnalysis } from './analysis';
import { projectName } from './model';
import { ProjectNode } from './protocol';

/** "Do these two names mean the same thing?", asked only when one answer is obvious. */
export interface ProjectNameQuestion {
  id: string;
  /** The names are more precise forms of the target: "Prepare tablets", "Prepare". */
  split: boolean;
  nodes: ProjectNode[];
  target: ProjectNode;
  /** Chronicles that use these names. */
  observationIds: number[];
}

/** A pending name with a single plausible match, present in more than half of the
 * chronicles of its category and absent from this one. The others wait on the page of
 * the observables. */
export function projectNameQuestions(view: Pick<ProjectAnalysis, 'protocol' | 'rows'>) {
  const main = new Set(view.rows.filter((r) => !r.secondOf).map((r) => r.observationId));
  const found = new Map<string, ProjectNameQuestion>();
  const words = (name: string) => ' ' + projectName(name) + ' ';
  for (const node of view.protocol.pending) {
    const category = view.protocol.categories.find((c) => c.key === node.category);
    if (!category) continue;
    const ids = [...new Set(node.sources.map((s) => s.observationId))].filter((id) => main.has(id));
    if (!ids.length) continue;
    const usual = category.codes.filter(
      (c) =>
        c.key !== node.key &&
        c.ids.length * 2 > category.ids.length &&
        !c.ids.some((id) => ids.includes(id)),
    );
    const inside = usual.filter((c) => words(node.name).includes(words(c.name)));
    const target =
      inside.length === 1 ? inside[0] : !inside.length && usual.length === 1 ? usual[0] : undefined;
    if (!target) continue;
    const split = inside.length === 1;
    const id = [category.key, target.key, split, ids.join()].join('|');
    const question = found.get(id) ?? { id, split, nodes: [], target, observationIds: ids };
    question.nodes.push(node);
    found.set(id, question);
  }
  // Two names of one chronicle cannot both mean the same thing, unless they are finer
  // forms of it.
  const all = [...found.values()];
  return all.filter(
    (q) =>
      q.split ||
      (q.nodes.length === 1 &&
        !all.some(
          (x) =>
            x !== q &&
            x.target.key === q.target.key &&
            x.observationIds.some((id) => q.observationIds.includes(id)),
        )),
  );
}
