import { computed, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  arrangementEdit,
  arrangementOf,
  emptyArrangement,
  type ArrangeWords,
  type Arrangement,
  type Project,
  type ProjectCandidate,
  type ProjectChronicle,
} from '@actograph/core';
import { useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { inBox, onto, withFormerValues } from './board';

/** "5 chronicles, including 1 that does not count": the number agrees with the cards. */
export function useCountText() {
  const { t } = useI18n();
  return (a: Arrangement, box: string, key = 'compare.countBox') => {
    const ids = inBox(a, box);
    const counted = a.counted[box];
    const others =
      a.kind === 'duo'
        ? ids.includes(counted)
          ? ids.length - 1
          : 0
        : ids.filter((id) => a.second[id]).length;
    const total = t(key, ids.length);
    return others ? total + ', ' + t('compare.notCounted', others) : total;
  };
}

/** Default names of the groups, in the language of the application. */
export function useArrangeWords(): ArrangeWords {
  const { t, locale } = useI18n();
  return {
    text: (key, params) => t('compare.' + key, params ?? {}),
    get locale() {
      return locale.value;
    },
  };
}
/** "05/10/2026 08:10, 1h": what tells two chronicles of the same name apart. */
export function useWhen() {
  const { date, fd } = useProjectFormat();
  return (o: ProjectCandidate) =>
    [
      o.startMs === null && o.timeZone !== null
        ? ''
        : date(o as ProjectChronicle),
      o.elapsed ? fd(o.elapsed, false) : '',
    ]
      .filter(Boolean)
      .join(', ');
}
/** The groups on the screen and the former ones, gesture by gesture. */
export function useBoard(
  words: ArrangeWords,
  changed: (after: Arrangement, before: Arrangement) => void = () => undefined
) {
  const a = shallowRef(emptyArrangement('none', words));
  const past = shallowRef<Arrangement[]>([]);
  function show(next: Arrangement) {
    const before = a.value;
    a.value = next;
    changed(next, before);
  }
  return {
    a,
    past,
    canUndo: computed(() => past.value.length > 0),
    start(next: Arrangement, former: Arrangement[] = []) {
      a.value = next;
      past.value = former;
    },
    /** `kept`: a saved answer that undoing would not take back. */
    change(next: Arrangement, kept = false) {
      if (!kept) past.value = [...past.value, a.value];
      show(next);
    },
    undo() {
      const before = past.value[past.value.length - 1];
      if (!before) return;
      past.value = past.value.slice(0, -1);
      show(before);
    },
  };
}

/** Saves the groups of an open project. `asShown` is false when the screen must be read
 * again: the save failed, or the project had changed elsewhere. */
export function useBoardSave(words: ArrangeWords) {
  const { save } = useProjectData();
  const former = new Map<number, Record<string, string>>();
  return async (
    after: Arrangement,
    before: Arrangement,
    criterionId: string | null
  ) => {
    let calls = 0;
    const saved = await save((latest: Project) => {
      // Asked again only after a conflict the user chose to go over.
      const next = calls++
        ? onto(
            after,
            before,
            arrangementOf(latest, after.kind, words, criterionId)
          )
        : after;
      for (const m of latest.members)
        if (next.place[m.observationId] === undefined)
          former.set(m.observationId, m.values);
      return withFormerValues(
        arrangementEdit(next, words, latest, criterionId),
        former,
        latest
      );
    });
    return { saved, asShown: saved && calls === 1 };
  };
}
