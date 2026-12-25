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
  clientName?: string;
  createdAt?: number;
}

/** Une création toute fraîche s'annule sans question pendant ce délai. */
export const FRESH_CREATION_MS = 30 * 60_000;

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
 * Une cible qui ramène à la corbeille est une suppression : elle se confirme.
 * Seule exception, `caller` retire aussitôt ce qu'il vient de créer : rien n'a
 * suivi la création, ni de l'IA, même défait depuis, ni à la main. L'application
 * se reconnaît à son nom, seul gardé dans le journal.
 *
 * Rend null si la cible n'existe pas ou n'est plus en vigueur.
 */
export function planUndo<Row extends HistoryRow>(
  rows: readonly Row[],
  current: string | null,
  targetId?: number,
  caller?: { clientName: string; now: number },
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
  const freshCreation =
    target.kind === 'create' &&
    index === 0 &&
    !!caller &&
    caller.clientName === target.clientName &&
    caller.now - (target.createdAt ?? 0) < FRESH_CREATION_MS;
  return {
    target,
    // Une annulation sur le chemin et ce qu'elle a défait se compensent.
    later: path.slice(0, index).filter(({ kind }) => kind !== 'undo'),
    overwritesManualWork,
    toTrash,
    available: toTrash || target.hasSnapshot,
    needsConfirmation: overwritesManualWork || (toTrash && !freshCreation),
  };
}
