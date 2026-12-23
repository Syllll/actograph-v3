/**
 * Panneau d'édition de plage ancré au geste (`RangeEditPanel.vue`) : état du
 * panneau et présentation (`RangeEditingPresenter`) à fournir à
 * `useRangeEditing`, par option ou par `provide(RANGE_EDITING_PRESENTER, …)`.
 *
 * L'enchaînement reste celui de `useRangeEditing` (plan, fin explicite,
 * ajustement, écriture groupée) : le panneau en montre chaque étape au même
 * endroit au lieu d'ouvrir des dialogues. Il accepte un intitulé nouveau et
 * une couleur : il les renvoie comme intention (`createObservable`,
 * `observableColor`), que `useRangeEditing` n'écrit qu'après l'accord.
 */
import { getCurrentScope, onScopeDispose, reactive, readonly, toRaw } from 'vue';
import type { RangeAdjustment } from '@actograph/core';
import type {
  RangeAdjustmentRequest,
  RangeConfirmRequest,
  RangeEditAnchor,
  RangeEditingPresenter,
  RangeEditorRequest,
} from 'src/composables/use-range-editing';
import type { RangeEditDialogResult } from 'src/pages/userspace/observation/_components/readings-side/range-edit-types';
import { useObservation } from 'src/composables/use-observation';
import { findObservableInCategory } from 'src/utils/protocol-groups';
import { resolveObservableChartColor } from '@services/observations/protocol-graph-preferences.utils';
import type { IProtocol } from '@services/observations/interface';

/** Réponse de l'étape d'édition : la plage voulue et, s'il y a lieu, la couleur. */
export type RangePanelEditAnswer =
  | (Extract<RangeEditDialogResult, { action: 'save' }> & { color?: string | null })
  | Extract<RangeEditDialogResult, { action: 'delete' }>;

export type RangePanelView =
  | { kind: 'edit'; request: RangeEditorRequest }
  | { kind: 'adjust'; request: RangeAdjustmentRequest }
  | { kind: 'confirm'; request: RangeConfirmRequest }
  | { kind: 'busy' };

export interface RangeEditPanelState {
  view: RangePanelView | null;
  anchor: RangeEditAnchor | null;
  /** Instant (ms) du dernier changement d'étape : les clics qui le suivent de près sont ignorés. */
  changedAt: number;
}

/** Délai (ms) pendant lequel un geste ne répond pas à une étape qui vient d'apparaître. */
export const STEP_GESTURE_DELAY_MS = 350;

export interface RangeEditPanelOptions {
  /** Réponse à « reculer le début ? » ; par défaut la question dans le panneau. */
  confirmStartMove?: RangeEditingPresenter['confirmStartMove'];
}

export const useRangeEditPanel = (options: RangeEditPanelOptions = {}) => {
  const observation = useObservation();

  const state = reactive<RangeEditPanelState>({ view: null, anchor: null, changedAt: 0 });
  let settle: ((value: unknown) => void) | null = null;
  // Écran démonté : plus de panneau pour répondre, toute question vaut abandon.
  let disposed = false;

  const ask = <T>(view: RangePanelView): Promise<T> => new Promise<T>((resolve) => {
    settle?.(null);
    if (disposed) {
      resolve(null as T);
      return;
    }
    state.view = view;
    state.changedAt = Date.now();
    settle = (value) => resolve(value as T);
  });

  const answer = (value: unknown) => {
    const resolve = settle;
    settle = null;
    // Entre deux étapes, le panneau reste en place, inactif.
    state.view = { kind: 'busy' };
    // Valeur lue à travers l'état du panneau : on rend l'objet d'origine.
    resolve?.(value && typeof value === 'object' ? toRaw(value) : value);
  };

  const observableId = (categoryId: string, name: string): string | null => {
    const items = observation.protocol.sharedState.currentProtocol?._items ?? [];
    return findObservableInCategory(items, categoryId, name)?.id ?? null;
  };

  /** Couleur d'un intitulé de la catégorie, comme sur le graphe ; `null` s'il n'existe pas. */
  const colorOf = (categoryId: string, name: string): string | null => {
    const id = observableId(categoryId, name);
    const current = observation.protocol.sharedState.currentProtocol as IProtocol | null;
    return id && current ? resolveObservableChartColor(id, categoryId, current) : null;
  };

  const presenter: RangeEditingPresenter = {
    createsObservables: true,
    editRange: async (request) => {
      state.anchor = request.anchor ?? state.anchor;
      const result = await ask<RangePanelEditAnswer | null>({ kind: 'edit', request });
      if (!result) return null;
      if (result.action === 'delete') return result;
      const { categoryId, observableName } = result.edit;
      const category = request.categories.find((entry) => entry.categoryId === categoryId);
      if (!category) return null;
      // Rien n'est écrit ici : l'intitulé nouveau et la couleur suivent l'accord.
      return {
        action: 'save',
        edit: result.edit,
        createObservable: !category.observableNames.includes(observableName),
        observableColor: result.color ?? null,
      };
    },
    chooseAdjustment: (request) => ask<RangeAdjustment | null>({ kind: 'adjust', request }),
    confirm: async (request) => (await ask<boolean | null>({ kind: 'confirm', request })) === true,
    ...(options.confirmStartMove ? { confirmStartMove: options.confirmStartMove } : {}),
    close: () => {
      settle?.(null);
      settle = null;
      state.view = null;
    },
  };

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      presenter.close?.();
    });
  }

  return {
    state: readonly(state) as Readonly<RangeEditPanelState>,
    presenter,
    colorOf,
    /** Réponse de l'étape affichée (`null` : annuler). */
    answer,
    /**
     * Réponse donnée par un clic : ignorée juste après un changement
     * d'étape (un double clic ne valide pas l'étape suivante). Le clavier
     * passe par `answer`.
     */
    respond: (value: unknown) => {
      if (Date.now() - state.changedAt < STEP_GESTURE_DELAY_MS) return;
      answer(value);
    },
    cancel: () => answer(null),
  };
};

export type RangeEditPanelController = ReturnType<typeof useRangeEditPanel>;
