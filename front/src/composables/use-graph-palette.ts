/**
 * Couleurs du graphe : palettes (dialogue `ApplyPaletteDialog` puis écriture
 * des couleurs observable par observable, rechargement du protocole et
 * notification) et couleur d'un seul observable, par la route des
 * préférences graphiques. Extrait du tiroir de personnalisation du graphe
 * pour être appelé depuis tout écran qui montre le graphe.
 */
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { syncCategoryGroups } from '@actograph/core';
import { protocolService, type ProtocolItem } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { categoryColorsFromRows, writePaletteColors } from 'src/utils/graph-palette-plan';
import { useGraph } from 'src/pages/userspace/analyse/_components/graph/use-graph';
import ApplyPaletteDialog, {
  type ApplyPaletteDialogResult,
} from 'src/pages/userspace/analyse/_components/graph-customization-drawer/ApplyPaletteDialog.vue';

export const useGraphPalette = () => {
  const $q = useQuasar();
  const { t } = useI18n();
  const observation = useObservation();
  const protocol = observation.protocol;
  const graph = useGraph();

  /** Groupes de catégories, dans l'ordre de l'axe (cibles de la palette). */
  const groupNames = computed(() => syncCategoryGroups(
    observation.sharedState.currentObservation?.meta?.categoryGroups,
    (protocol.sharedState.currentProtocol?._items ?? []) as unknown as Array<{ meta?: Record<string, unknown> }>,
  ).map((group) => group.name));

  /** Recharge le protocole (un seul redessin) ; en cas d'échec, redessine. */
  const reloadProtocol = async () => {
    const current = observation.sharedState.currentObservation;
    if (!current) return;
    try {
      await protocol.methods.loadProtocol(current);
    } catch (error) {
      console.error('Failed to reload the protocol after a color change:', error);
      graph.requestRedraw();
    }
  };

  /** Couleur d'un observable (préférences graphiques). Vrai si écrite. */
  const setObservableColor = async (observableId: string, color: string): Promise<boolean> => {
    const protocolId = protocol.sharedState.currentProtocol?.id;
    if (!protocolId) return false;
    try {
      await protocolService.updateItemGraphPreferences(Number(protocolId), observableId, { color });
    } catch (error) {
      console.error('Failed to set an observable color:', error);
      $q.notify({ type: 'negative', message: t('graphUi.prefsUpdateFailed') });
      return false;
    }
    await reloadProtocol();
    return true;
  };

  /**
   * Écrit les couleurs de la palette observable par observable, en série
   * (la route n'écrit qu'un item à la fois), puis la couleur des catégories,
   * et recharge le protocole une seule fois : un seul redessin du graphe.
   */
  const applyPaletteRows = async (protocolId: number, rows: ApplyPaletteDialogResult) => {
    const result = await writePaletteColors(rows, (observableId, color) =>
      protocolService.updateItemGraphPreferences(protocolId, observableId, { color }));
    const total = result.applied.length + (result.failed ? 1 : 0) + result.skipped.length;

    if (!result.failed) {
      try {
        for (const [categoryId, color] of categoryColorsFromRows(rows)) {
          await protocolService.updateItemGraphPreferences(protocolId, categoryId, { color });
        }
      } catch (error) {
        // Le graphe a déjà ses couleurs : seule une pastille de catégorie reste ancienne.
        console.error('Failed to set a category color from the palette:', error);
      }
    }
    if (result.applied.length > 0) await reloadProtocol();

    if (result.failed) {
      console.error('Failed to apply a palette color:', result.failed.error);
      const apiMessage = (result.failed.error as { response?: { data?: { message?: unknown } } })
        ?.response?.data?.message;
      $q.notify({
        type: 'negative',
        message: t('graphUi.paletteApplyFailed', {
          name: result.failed.row.observableName,
          applied: result.applied.length,
          total,
        }),
        caption: typeof apiMessage === 'string' ? apiMessage : undefined,
      });
      return;
    }
    $q.notify({
      type: 'positive',
      message: t('graphUi.paletteApplied', { count: result.applied.length }),
    });
  };

  /** Ouvre le dialogue des palettes ; à l'accord, écrit les couleurs. */
  const openPaletteDialog = async () => {
    const currentProtocol = protocol.sharedState.currentProtocol;
    if (!currentProtocol?.id) return;
    const rows = await new Promise<ApplyPaletteDialogResult | null>((resolve) => {
      let settled = false;
      const settle = (value: ApplyPaletteDialogResult | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      $q.dialog({
        component: ApplyPaletteDialog,
        componentProps: {
          items: (currentProtocol._items ?? []) as ProtocolItem[],
          groupNames: groupNames.value,
        },
      })
        .onOk((value: ApplyPaletteDialogResult) => settle(value))
        .onCancel(() => settle(null))
        .onDismiss(() => settle(null));
    });
    if (!rows) return;
    await applyPaletteRows(currentProtocol.id, rows);
  };

  return { openPaletteDialog, applyPaletteRows, setObservableColor };
};
