/**
 * Annotations du graphe côté front : état lu dans `observation.meta`,
 * affichage dans le moteur, écriture, historique et éditeur.
 *
 * L'état n'est pas copié : annuler ou rétablir réécrit `meta.annotations` et
 * le graphe suit. Seule exception : une annotation en cours de création n'est
 * écrite qu'à la fermeture de l'éditeur, et seulement si elle a un texte. Si
 * l'enregistrement échoue, l'éditeur se rouvre avec le texte saisi.
 */
import { computed, effectScope, shallowRef, watch } from 'vue';
import { Dialog, Notify, type DialogChainObject } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  addAnnotation,
  ANNOTATIONS_MAX_ITEMS,
  ANNOTATIONS_META_KEY,
  readAnnotations,
  reconcileAnnotationRows,
  removeAnnotation,
  resolveAnnotationsForGraph,
  resolveAnnotationStyle,
  setAnnotationLegendName,
  setAnnotationsHidden,
  setAnnotationsSummary,
  updateAnnotation,
  writeAnnotations,
  type AnnotationItem,
  type AnnotationRow,
  type AnnotationsError,
  missingCoveredRows,
  type AnnotationsResult,
  type AnnotationsState,
  type AnnotationStyle,
  type CoveredRow,
  type IProtocolItem,
} from '@actograph/core';
import type { PixiApp } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { useObservationEditable } from 'src/composables/use-observation-editable';
import { annotationsDisplayed, setLocalAnnotationsVisibility } from 'src/utils/annotations-visibility';
import AnnotationEditor, { type AnnotationEditorDraft, type AnnotationEditorResult } from '@components/graph-tools/AnnotationEditor.vue';
import { holdEditorOpen } from 'src/utils/open-editors';
import { openAnnotationsPanel } from './use-annotations-panel';
import { exposeE2eHook } from './e2e-hooks';
import { applyObservationMetaPatch, bindObservationMeta } from './meta-patch';
import { pushHistoryEntry, runGraphWrite, settlePendingMeta } from './use-graph-history';
import { useGraphTools } from './use-graph-tools';

type CreateEvent = {
  kind: 'note' | 'zone';
  atMs: number;
  toMs?: number;
  categoryId?: string;
  observableName?: string;
  yRatio?: number;
  rows?: CoveredRow[];
  offset?: { dx: number; dy: number };
  client: { x: number; y: number };
};
type TapEvent = { id: string; client: { x: number; y: number } };
type ChangeEvent = {
  id: string;
  patch: {
    atMs?: number;
    toMs?: number;
    categoryId?: string | null;
    observableName?: string | null;
    yRatio?: number;
    rows?: CoveredRow[] | null;
    offset?: { dx: number; dy: number };
  };
};
/** `skipped` : rien à écrire, ou refus déjà affiché. `failed` : l'enregistrement n'a pas abouti. */
export type WriteOutcome = 'written' | 'skipped' | 'failed';
type ActionCode = 'annotation-add' | 'annotation-edit' | 'annotation-move' | 'annotation-delete'
  | 'annotation-style' | 'annotation-hide' | 'annotation-show' | 'annotation-summary' | 'annotation-legend';

/** Bulle posée au-dessus de la pointe, pour ne pas la couvrir. */
const DEFAULT_NOTE_OFFSET = { dx: 0, dy: -56 };
const HISTORY_TEXT_LENGTH = 40;

/** Annotation en cours de création : affichée, pas encore écrite. */
const draft = shallowRef<{ observationId: number; item: AnnotationItem } | null>(null);
/** Annotation posée que l'éditeur modifie : montrée telle qu'elle est saisie. */
const editing = shallowRef<{ observationId: number; id: string; draft: AnnotationEditorDraft } | null>(null);
/** Graphe branché, pour mettre une annotation en évidence. */
let engine: PixiApp | null = null;
/** Un seul éditeur ouvert à la fois. */
let editor: DialogChainObject | null = null;
/** Textes pas enregistrés, à rouvrir quand l'éditeur en cours se ferme. */
let toReopen: Array<() => void> = [];
/** Ferme l'avis « Annotation masquée », dont le bouton n'a de sens qu'à côté du graphe. */
let dismissHidden: (() => void) | null = null;

function findRowItems(
  protocol: readonly IProtocolItem[],
  categoryId: string,
): IProtocolItem | undefined {
  for (const item of protocol) {
    if (item.id === categoryId) return item;
    const nested = item.children && findRowItems(item.children, categoryId);
    if (nested) return nested;
  }
  return undefined;
}

/** Ligne désignée par identifiant et par nom, `undefined` si la catégorie est inconnue. */
function rowFor(
  protocol: readonly IProtocolItem[],
  categoryId: string,
  observableName?: string | null,
): AnnotationRow | undefined {
  const category = findRowItems(protocol, categoryId);
  if (!category) return undefined;
  const row: AnnotationRow = { categoryId: category.id, category: category.name };
  if (observableName) {
    const observable = category.children?.find((child) => child.name === observableName);
    row.observable = observableName;
    if (observable) row.observableId = observable.id;
  }
  return row;
}

/** Lignes couvertes par une zone, désignées par identifiant et par nom. */
const rowsFor = (protocol: readonly IProtocolItem[], rows: readonly CoveredRow[]): AnnotationRow[] =>
  rows.flatMap(({ categoryId, observableName }) => rowFor(protocol, categoryId, observableName) ?? []);

const historyText = (text: string): string =>
  text.length > HISTORY_TEXT_LENGTH ? `${text.slice(0, HISTORY_TEXT_LENGTH - 1)}…` : text;

export function useGraphAnnotations() {
  const observation = useObservation();
  const editable = useObservationEditable();
  const tools = useGraphTools();
  // Lie `meta-patch` à la chronique, hors d'un `setup` il ne le pourrait pas.
  bindObservationMeta(observation);
  const { t } = useI18n();

  const currentId = (): number | null => observation.sharedState.currentObservation?.id ?? null;
  const meta = () => observation.sharedState.currentObservation?.meta as Record<string, unknown> | null | undefined;
  const protocol = (): IProtocolItem[] =>
    (observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];

  const state = computed<AnnotationsState>(() => readAnnotations(meta()));
  const readOnly = computed(() => !editable.value || state.value.readOnly);
  const visible = computed(() => annotationsDisplayed(currentId(), state.value.visible));
  const count = computed(() => state.value.items.length);

  const notify = (message: string) => {
    Notify.create({ type: 'warning', message });
  };
  const notifyReadOnly = () => {
    notify(t(state.value.readOnly ? 'graphAnnotations.newerVersion' : 'graphAnnotations.readOnly'));
  };
  const notifyError = (error: AnnotationsError) => {
    if (error === 'limit-reached') notify(t('graphAnnotations.limitReached', { max: ANNOTATIONS_MAX_ITEMS }));
    else if (error === 'read-only') notifyReadOnly();
  };

  /**
   * Écrit un changement, à son tour parmi les écritures du graphe, puis
   * l'inscrit dans l'historique si `code` est donné : une annulation demandée
   * pendant l'écriture attend l'entrée. `change` part de l'état du moment et
   * rend `null` s'il n'y a rien à écrire. L'affichage (`setVisible`) et la
   * réconciliation ne sont pas des actions.
   */
  const commit = (
    change: () => AnnotationsState | null,
    code?: ActionCode,
    text = '',
  ): Promise<WriteOutcome> => {
    const id = currentId();
    return runGraphWrite(async () => {
      if (id === null || currentId() !== id) return 'skipped';
      const settled = await settlePendingMeta();
      if (currentId() !== id) return 'skipped';
      if (!settled) {
        notify(t('graphTools.history.annotationsPending'));
        return 'failed';
      }
      const next = change();
      if (!next) return 'skipped';
      const before = meta()?.[ANNOTATIONS_META_KEY];
      const after = writeAnnotations(next);
      try {
        await applyObservationMetaPatch({ [ANNOTATIONS_META_KEY]: after });
      } catch (error) {
        console.error('Failed to save annotations:', error);
        if (currentId() !== id) return 'skipped';
        Notify.create({ type: 'negative', message: t('graphAnnotations.writeFailed') });
        return 'failed';
      }
      if (!code || currentId() !== id) return 'written';
      pushHistoryEntry({
        label: { code, counts: { created: 0, updated: 0, deleted: 0 }, params: { text: historyText(text) } },
        meta: { before: { [ANNOTATIONS_META_KEY]: before }, after: { [ANNOTATIONS_META_KEY]: after } },
      });
      return 'written';
    });
  };

  /** État obtenu, ou `null` avec le message qui dit le refus. */
  const accepted = (result: AnnotationsResult): AnnotationsState | null => {
    if (result.ok) return result.state;
    notifyError(result.error);
    return null;
  };

  const setVisible = async (next: boolean): Promise<void> => {
    const id = currentId();
    if (id === null) return;
    if (readOnly.value) {
      setLocalAnnotationsVisibility({ observationId: id, visible: next });
      return;
    }
    setLocalAnnotationsVisibility(null);
    await commit(() => (state.value.visible === next ? null : { ...state.value, visible: next }));
  };

  const openEditor = (
    item: AnnotationItem,
    client: { x: number; y: number },
    { posed, onDraft, onClose }: {
      /** Déjà dans la chronique : elle peut être masquée. */
      posed: boolean;
      onDraft: (draft: AnnotationEditorDraft) => void;
      onClose: (result: AnnotationEditorResult) => void;
    },
  ) => {
    const id = currentId();
    const release = holdEditorOpen();
    const dialog = Dialog.create({
      component: AnnotationEditor,
      componentProps: {
        kind: item.kind,
        text: item.text,
        display: item.show ?? 'always',
        ...resolveAnnotationStyle(item),
        posed,
        client,
        onDraft,
      },
    });
    editor = dialog;
    dialog.onOk((result: AnnotationEditorResult) => {
      // Chronique fermée ou remplacée entre-temps : rien n'est écrit.
      if (currentId() === id) onClose(result);
    }).onDismiss(() => {
      release();
      if (editor !== dialog) return;
      editor = null;
      toReopen.shift()?.();
    });
  };

  /** Enregistre un texte saisi ; en cas d'échec, `reopen` rouvre l'éditeur avec ce texte. */
  const saveText = async (write: () => Promise<WriteOutcome>, reopen: () => void): Promise<void> => {
    const id = currentId();
    if ((await write()) !== 'failed' || currentId() !== id) return;
    if (editor) toReopen.push(reopen);
    else reopen();
  };

  const openCreation = (observationId: number, item: AnnotationItem, client: { x: number; y: number }) => {
    draft.value = { observationId, item };
    openEditor(item, client, {
      posed: false,
      onDraft: ({ text, shape, color }) => {
        draft.value = { observationId, item: { ...item, text, shape, color } };
      },
      onClose: (result) => {
        const text = result.text.trim();
        if (result.deleted || !text) {
          draft.value = null;
          return;
        }
        const { shape, color } = result;
        const written: AnnotationItem = {
          ...item, text, shape, color, ...(item.kind === 'note' ? { show: result.show } : {}),
        };
        // Reste affichée jusqu'à ce que l'état écrit la remplace.
        draft.value = { observationId, item: written };
        // La suivante reprend l'aspect choisi.
        tools.setAnnotationStyle(item.kind, { shape, color });
        void saveText(() => commit(() => {
          if (draft.value?.item === written) draft.value = null;
          return accepted(addAnnotation(state.value, written));
        }, 'annotation-add', text), () => openCreation(observationId, written, client));
      },
    });
  };

  const create = (event: CreateEvent) => {
    const id = currentId();
    if (id === null) return;
    const row = event.categoryId
      ? rowFor(protocol(), event.categoryId, event.observableName)
      : undefined;
    const rows = rowsFor(protocol(), event.rows ?? []);
    const added = addAnnotation(state.value, {
      kind: event.kind,
      at: event.atMs,
      ...(event.toMs !== undefined ? { to: event.toMs } : {}),
      ...(row ? { row } : {}),
      ...(rows.length ? { rows } : {}),
      ...(!row && event.yRatio !== undefined ? { y: event.yRatio } : {}),
      text: '',
      ...tools.annotationStyle.value,
      ...(event.kind === 'note' ? { offset: { ...DEFAULT_NOTE_OFFSET } } : {}),
      ...(event.offset ? { offset: event.offset } : {}),
    });
    if (!added.ok) {
      notifyError(added.error);
      return;
    }
    const item = added.state.items[added.state.items.length - 1];
    openCreation(id, item, event.client);
  };

  const remove = (id: string) => {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item) return;
    void commit(() => {
      const removed = removeAnnotation(state.value, id);
      return removed.ok ? removed.state : null;
    }, 'annotation-delete', item.text);
  };

  /** Éditeur d'une annotation posée, au besoin avec une saisie que l'enregistrement a refusée. */
  const openEdit = (id: string, client: { x: number; y: number }, unsaved: Partial<AnnotationItem> = {}) => {
    const stored = state.value.items.find((entry) => entry.id === id);
    if (!stored) return;
    const observationId = currentId();
    const onClose = (result: AnnotationEditorResult) => {
      // Supprimée ailleurs pendant la saisie (autre fenêtre) : rien à faire.
      const item = state.value.items.find((entry) => entry.id === id);
      if (!item) return;
      // Masquer garde l'annotation, même quand son texte vient d'être effacé.
      const text = result.text.trim() || (result.hidden ? item.text : '');
      // Comme à la création : sans texte, pas d'annotation.
      if (result.deleted || !text) {
        remove(id);
        return;
      }
      const patch: Partial<AnnotationItem> = {};
      if (text !== item.text) patch.text = text;
      if (item.kind === 'note' && result.show !== (item.show ?? 'always')) patch.show = result.show;
      const { shape, color } = resolveAnnotationStyle(item);
      if (result.shape !== shape) patch.shape = result.shape;
      if (result.color !== color) patch.color = result.color;
      if (result.hidden) patch.hidden = true;
      if (!Object.keys(patch).length) return;
      const code = result.hidden ? 'annotation-hide' : 'annotation-edit';
      void saveText(
        async () => {
          const outcome = await commit(() => accepted(updateAnnotation(state.value, id, patch)), code, text);
          if (outcome === 'written' && result.hidden) notifyHidden();
          return outcome;
        },
        () => openEdit(id, client, patch),
      );
    };
    openEditor({ ...stored, ...unsaved }, client, {
      posed: true,
      onDraft: (value) => {
        if (observationId !== null) editing.value = { observationId, id, draft: value };
      },
      onClose: (result) => {
        editing.value = null;
        onClose(result);
      },
    });
  };

  /** Où retrouver une annotation retirée du graphe. */
  const notifyHidden = () => {
    if (!engine) return;
    dismissHidden = Notify.create({
      message: t('graphAnnotations.hiddenNotice'),
      actions: [{ label: t('graphAnnotations.openList'), color: 'white', handler: openAnnotationsPanel }],
    });
  };

  const textOf = (id: string): string => state.value.items.find((item) => item.id === id)?.text ?? '';

  // Modifications faites depuis la liste.
  const editText = (id: string, text: string) => commit(
    () => (textOf(id) === text ? null : accepted(updateAnnotation(state.value, id, { text }))),
    'annotation-edit', text,
  );
  const restyle = (id: string, style: Partial<AnnotationStyle>) => commit(() => {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item) return null;
    const current = resolveAnnotationStyle(item);
    const same = (style.shape ?? current.shape) === current.shape && (style.color ?? current.color) === current.color;
    return same ? null : accepted(updateAnnotation(state.value, id, style));
  }, 'annotation-style', textOf(id));
  const setHidden = (ids: readonly string[], hidden: boolean) => commit(
    () => accepted(setAnnotationsHidden(state.value, ids, hidden)),
    hidden ? 'annotation-hide' : 'annotation-show',
    ids.length === 1 ? textOf(ids[0]) : '',
  );
  const setSummary = (summary: string) => commit(() => {
    const next = setAnnotationsSummary(state.value, summary);
    return !next.ok || next.state.summary === state.value.summary ? null : next.state;
  }, 'annotation-summary');
  const setLegendName = (part: 'shapes' | 'colors', key: string, name: string) => commit(() => {
    const next = setAnnotationLegendName(state.value, part, key, name);
    return !next.ok || next.state.legend[part][key] === state.value.legend[part][key] ? null : next.state;
  }, 'annotation-legend', name.trim());

  const change = ({ id, patch }: ChangeEvent): Promise<unknown> | undefined => {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item) return undefined;
    const next: Partial<AnnotationItem> = {};
    if (patch.atMs !== undefined) next.at = patch.atMs;
    if (patch.toMs !== undefined) next.to = patch.toMs;
    if (patch.offset) next.offset = patch.offset;
    if (patch.rows) {
      const rows = rowsFor(protocol(), patch.rows);
      if (rows.length) next.rows = [...rows, ...missingCoveredRows(item, protocol())];
    } else if (patch.categoryId) {
      const row = rowFor(protocol(), patch.categoryId, patch.observableName);
      if (row) {
        next.row = row;
        next.y = undefined;
      }
    } else if (patch.categoryId === null) {
      next.row = undefined;
      next.y = patch.yRatio;
    }
    return commit(() => accepted(updateAnnotation(state.value, id, next)), 'annotation-move', item.text);
  };

  /** Branche un graphe prêt ; rend la fonction de débranchement. */
  const attach = (pixiApp: PixiApp): (() => void) => {
    /** Textes montrés, pour les essais de bout en bout. */
    let shownTexts: string[] = [];
    const push = () => {
      const pending = draft.value;
      const edited = editing.value?.observationId === currentId() ? editing.value : null;
      const current = !edited ? state.value : {
        ...state.value,
        items: state.value.items.map((item) => (item.id === edited.id ? { ...item, ...edited.draft } : item)),
      };
      const shown = pending && pending.observationId === currentId()
        ? { ...current, items: [...current.items, pending.item] }
        : current;
      const items = resolveAnnotationsForGraph(shown, protocol());
      shownTexts = visible.value ? items.map((item) => item.text) : [];
      pixiApp.setAnnotations(items, { visible: visible.value });
    };

    const reconcile = () => {
      if (observation.sharedState.loading || currentId() === null || readOnly.value) return;
      void commit(() => {
        const result = reconcileAnnotationRows(state.value, protocol());
        return result.changed ? result.state : null;
      });
    };

    /**
     * Les gestes ne comptent qu'avec l'outil Annoter. Le moteur garde
     * l'ébauche ou l'aperçu jusqu'au prochain envoi : il a toujours lieu,
     * même quand rien n'est écrit.
     */
    const handle = (action: () => Promise<unknown> | void) => {
      let writing: Promise<unknown> | void = undefined;
      if (tools.tool.value === 'annotate' && !editor) {
        if (readOnly.value) notifyReadOnly();
        else writing = action();
      }
      // Pendant une écriture, l'aperçu reste en place jusqu'à son résultat.
      if (writing) void writing.finally(push);
      else push();
    };
    const onCreate = (event: CreateEvent) => handle(() => create(event));
    const onTap = (event: TapEvent) => handle(() => openEdit(event.id, event.client));
    const onChange = (event: ChangeEvent) => handle(() => change(event));

    pixiApp.events.on('annotationCreate', onCreate);
    pixiApp.events.on('annotationTap', onTap);
    pixiApp.events.on('annotationChange', onChange);

    const removeHook = exposeE2eHook('__ACTOGRAPH_ANNOTATIONS__', () => shownTexts);

    const scope = effectScope(true);
    scope.run(() => {
      // Changement de chronique : l'éditeur ne la concerne plus.
      watch(currentId, () => {
        draft.value = null;
        editing.value = null;
        toReopen = [];
        editor?.hide();
      });
      // Ouverture de la chronique et changement de protocole.
      watch(
        [currentId, () => observation.sharedState.loading, () => JSON.stringify(
          protocol().map((category) => [category.id, category.name,
            category.children?.map((child) => [child.id, child.name])]),
        )],
        reconcile,
        { immediate: true },
      );
      watch([state, visible, draft, editing], push, { immediate: true });
      watch(
        () => observation.protocol.sharedState.currentProtocol,
        push,
        { deep: true },
      );
      // Choisir Annoter affiche les annotations.
      watch(tools.tool, (tool) => {
        if (tool === 'annotate' && !visible.value) void setVisible(true);
      });
    });

    engine = pixiApp;

    return () => {
      if (engine === pixiApp) {
        engine = null;
        dismissHidden?.();
        dismissHidden = null;
      }
      scope.stop();
      removeHook();
      pixiApp.events.off('annotationCreate', onCreate);
      pixiApp.events.off('annotationTap', onTap);
      pixiApp.events.off('annotationChange', onChange);
    };
  };

  return {
    state,
    visible,
    readOnly,
    count,
    setVisible,
    attach,
    editText,
    restyle,
    setHidden,
    setSummary,
    setLegendName,
    remove,
    highlight: (id: string | null) => engine?.highlightAnnotation(id),
  };
}
