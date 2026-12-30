import { useI18n } from 'vue-i18n';
import { undoProjectLinks, type ProjectData, type ProjectMatch, type ProjectNode } from '@actograph/core';
import { project, snapshot, useProjectData } from 'src/composables/use-projects/data';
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
  /** All the lines in one request. Gives back the project of before, to undo. */
  async function link(nodes: ProjectNode[], to: ProjectNode | 'apart') {
    const before = project.value;
    const links = nodes.map((n) => ({ from: n.key, to: to === 'apart' ? to : to.key }));
    // It is no longer apart, since the others are counted with it.
    const free = to !== 'apart' && to.link === 'apart' ? [{ from: to.key, to: null }] : [];
    return (await save({ link: [...free, ...links] })) ? before : undefined;
  }
  return {
    link,
    /** Only on the project that the answer produced. */
    async undo(before: ProjectData) {
      const now = snapshot.value;
      if (!now) return false;
      const links = undoProjectLinks(before, now.project, now.chronicles);
      return !links.length || save({ link: links });
    },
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
      const before = await link(others, target);
      if (!before) return undefined;
      const same = others.every((n) => n.name === target.name);
      return {
        before,
        text: same
          ? t('projects.joinedSame', { n: nodes.length, target: target.name })
          : t('projects.joinedCategories', { names: names([target, ...others]), target: target.name }),
      };
    },
    /** The most used one stays as it is: a new chronicle can still be compared with it. */
    async keep(m: ProjectMatch) {
      const before = await link(m.nodes.slice(1), 'apart');
      if (!before) return undefined;
      return {
        before,
        text:
          m.kind === 'same'
            ? t('projects.keptSame', { n: m.nodes.length, target: m.nodes[0].name })
            : t('projects.keptCategories', { names: names(m.nodes) }),
      };
    },
  };
}
/** What was done, and the project before it. */
export type MatchAnswer = NonNullable<Awaited<ReturnType<ReturnType<typeof useMatches>['join']>>>;
