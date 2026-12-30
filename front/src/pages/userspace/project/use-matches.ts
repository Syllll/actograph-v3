import { useI18n } from 'vue-i18n';
import type { ProjectMatch, ProjectNode } from '@actograph/core';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';

/** Lines that may be one and the same: the question, and what the answers do. */
export function useMatches() {
  const { t } = useI18n(),
    { save } = useProjectData(),
    { quotedList, nameList, label } = useProjectFormat();
  const names = (nodes: ProjectNode[]) =>
    quotedList(
      nodes.map((n) => n.name),
      6
    );
  /** One request per line, the first failure stops: returns the lines that were changed. */
  async function link(nodes: ProjectNode[], to: string | null) {
    const done: ProjectNode[] = [];
    for (const n of nodes) {
      if (!(await save({ link: { from: n.key, to } }))) break;
      done.push(n);
    }
    return done;
  }
  return {
    text(m: ProjectMatch) {
      const [{ name }] = m.nodes;
      const n = m.nodes.length;
      if (m.kind === 'similar') return t('projects.similarCategories', { names: names(m.nodes) });
      return m.category
        ? t('projects.sameObservables', { n, name, category: label(m.category) ?? '' })
        : t('projects.sameCategories', { n, name });
    },
    /** Where each of them is used. */
    places: (m: ProjectMatch) =>
      m.nodes.map((n) => ({
        key: n.key,
        text: t('projects.inNames', {
          name: n.name,
          chronicles: nameList([...new Set(n.sources.map((s) => s.observationId))]),
        }),
      })),
    /** Count these lines with `target`, which gives the name. */
    async join(nodes: ProjectNode[], target: ProjectNode) {
      const others = nodes.filter((n) => n.key !== target.key);
      const fresh = view.value.protocol.nodes.find((n) => n.key === target.key);
      // It is no longer apart, since others are counted with it.
      if (fresh?.link === 'apart' && !(await link([target], null)).length) return undefined;
      const done = await link(others, target.key);
      if (!done.length) return undefined;
      const all = [target, ...done];
      const same = all.every((n) => n.name === target.name);
      return {
        done,
        settled: done.length === others.length,
        text: same
          ? t('projects.joinedSame', { n: all.length, target: target.name })
          : t('projects.joinedCategories', { names: names(all), target: target.name }),
      };
    },
    /** The most used one stays as it is: a new chronicle can still be compared with it. */
    async keep(m: ProjectMatch) {
      const others = m.nodes.slice(1);
      const done = await link(others, 'apart');
      if (!done.length) return undefined;
      return {
        done,
        settled: done.length === others.length,
        text:
          m.kind === 'same'
            ? t('projects.keptSame', { n: m.nodes.length, target: m.nodes[0].name })
            : t('projects.keptCategories', { names: names(m.nodes) }),
      };
    },
    undo: async (nodes: ProjectNode[]) => (await link(nodes, null)).length === nodes.length,
  };
}
export type MatchAnswer = NonNullable<Awaited<ReturnType<ReturnType<typeof useMatches>['join']>>>;
