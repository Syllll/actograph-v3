import type { McpInterventionKind } from '../../contracts/settings-api';

/**
 * Règles d'annulation, sans base de données.
 *
 * Chaque intervention est un passage d'un état à un autre. Une empreinte nulle
 * désigne la corbeille, ou une chronique qui n'existe pas encore : une création
 * a un « avant » nul, une suppression un « après » nul. Annuler une
 * intervention ramène donc toujours à son « avant », quelle que soit sa nature.
 */
export interface HistoryRow {
  id: number;
  kind: McpInterventionKind;
  /** Pour une annulation : l'intervention à l'« avant » de laquelle elle ramène. */
  undoTarget: number | null;
  contentHashBefore: string | null;
  contentHashAfter: string | null;
  hasSnapshot: boolean;
}

/**
 * Interventions encore en vigueur, de la plus récente à la plus ancienne.
 * `rows` : toutes celles d'une chronique, par identifiant croissant.
 *
 * Une annulation fait reprendre le chemin juste avant sa cible : tout ce
 * qu'elle a défait en sort, et y revient si elle est elle-même annulée.
 */
export function activePath<Row extends HistoryRow>(
  rows: readonly Row[],
): Row[] {
  const path: Row[] = [];
  let next = rows.length - 1;
  while (next >= 0) {
    const row = rows[next];
    path.push(row);
    const origin = row.undoTarget ?? row.id;
    do next--;
    while (next >= 0 && rows[next].id >= origin);
  }
  return path;
}

export interface UndoPlan<Row extends HistoryRow> {
  target: Row;
  /** Interventions plus récentes, défaites en même temps. */
  later: Row[];
  /** Un travail fait à la main serait perdu. */
  overwritesManualWork: boolean;
  /** L'« avant » de la cible est la corbeille. */
  toTrash: boolean;
  /** Photographie encore là. */
  available: boolean;
  needsConfirmation: boolean;
}

/**
 * `current` : empreinte actuelle, null à la corbeille. Sans `targetId`, la
 * cible est la dernière intervention en vigueur qui n'est pas une annulation :
 * deux « annule » de suite remontent de deux pas. Refaire ce qui vient d'être
 * annulé se demande en désignant l'annulation.
 *
 * Rend null si la cible n'existe pas ou n'est plus en vigueur.
 */
export function planUndo<Row extends HistoryRow>(
  rows: readonly Row[],
  current: string | null,
  targetId?: number,
): UndoPlan<Row> | null {
  const path = activePath(rows);
  const index = path.findIndex((row) =>
    targetId === undefined ? row.kind !== 'undo' : row.id === targetId,
  );
  if (index < 0) return null;
  const target = path[index];

  // Le travail manuel peut aussi se trouver entre deux interventions : comparer
  // le seul état actuel ne le verrait pas.
  let overwritesManualWork = current !== path[0].contentHashAfter;
  for (let step = 0; step < index; step++) {
    const { undoTarget, id } = path[step];
    const origin = rows.find((row) => row.id === (undoTarget ?? id));
    // Cible effacée par la rétention : rien à comparer.
    if (
      origin &&
      origin.contentHashBefore !== path[step + 1].contentHashAfter
    ) {
      overwritesManualWork = true;
    }
  }

  const toTrash = target.contentHashBefore === null;
  return {
    target,
    // Une annulation sur le chemin et ce qu'elle a défait se compensent.
    later: path.slice(0, index).filter(({ kind }) => kind !== 'undo'),
    overwritesManualWork,
    toTrash,
    available: toTrash || target.hasSnapshot,
    // Refaire une suppression reste une suppression.
    needsConfirmation:
      overwritesManualWork || (toTrash && target.kind !== 'create'),
  };
}
