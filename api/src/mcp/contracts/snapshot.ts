import {
  ANNOTATIONS_META_KEY,
  readAnnotations,
  writeAnnotations,
  CHRONICLE_INTERFACE_META_KEY,
  CHRONICLE_TYPE_META_KEY,
  getCategoryGroup,
  MOBILE_GRAPH_STROKE_WIDTH_META_KEY,
  MOBILE_GRAPH_SUPPORT_CATEGORY_ID_META_KEY,
  OBSERVATION_META_KEYS,
  READINGS_ADJUSTMENT_META_KEY,
} from '@actograph/core';
import { createHash } from 'node:crypto';

export interface SnapshotReading {
  id: number;
  type: string;
  name: string | null;
  description: string | null;
  /** ISO 8601, UTC. */
  dateTime: string;
  sortOrder: number | null;
  tempId: string | null;
}

/** Photographie d'une chronique avant une écriture de l'IA, pour l'annuler. */
export interface ChronicleSnapshotV1 {
  version: 1;
  observation: {
    name: string;
    description: string | null;
    mode: string | null;
    meta: Record<string, unknown> | null;
    type: string;
  };
  protocol: {
    name: string | null;
    description: string | null;
    /** JSON tel que stocké dans `protocols.items`. */
    items: string;
  } | null;
  activityGraph: { name: string | null; description: string | null } | null;
  /** Relevés non supprimés au moment de la photographie. */
  readings: SnapshotReading[];
}

/** Ce que `contentHash` lit d'une photographie. */
export interface SnapshotLike {
  observation: {
    name: string;
    description?: string | null;
    mode?: string | null;
    meta?: Record<string, unknown> | null;
  };
  protocol?: {
    name?: string | null;
    description?: string | null;
    items: string;
  } | null;
  readings: Array<{
    id?: number;
    type: string;
    name?: string | null;
    description?: string | null;
    dateTime: string | Date;
    sortOrder?: number | null;
  }>;
}

/**
 * Réglages d'affichage de `observations.meta`. Toute clé absente de cette liste
 * compte comme du contenu : une clé ajoutée plus tard demandera au pire une
 * confirmation de trop, jamais une de moins.
 *
 * Restent donc du contenu : annotations, type, saisie, fuseau, relevés
 * d'origine, groupes de catégories, fin obligatoire, pauses des statistiques.
 */
const VIEW_META_KEYS: ReadonlySet<string> = new Set([
  OBSERVATION_META_KEYS.graphTimeRange,
  OBSERVATION_META_KEYS.graphAxisUnit,
  OBSERVATION_META_KEYS.graphAxisOrigin,
  OBSERVATION_META_KEYS.graphFriezeHeight,
  OBSERVATION_META_KEYS.graphFriezeLabels,
  OBSERVATION_META_KEYS.readingsView,
  OBSERVATION_META_KEYS.newCategoryDefaults,
  CHRONICLE_INTERFACE_META_KEY,
  READINGS_ADJUSTMENT_META_KEY,
  // Clés écrites par l'interface, sans constante dans @actograph/core.
  'uiScale',
  'timeDisplayFormat',
  'graphYCompact',
  'graphXStretch',
  'graphXAxisFontSize',
  'graphYAxisFontSize',
  'graphXAxisLabelOrientation',
]);

/** Réglages de tracé que le mobile range dans `meta` d'un élément. */
const VIEW_ITEM_META_KEYS: ReadonlySet<string> = new Set([
  MOBILE_GRAPH_STROKE_WIDTH_META_KEY,
  MOBILE_GRAPH_SUPPORT_CATEGORY_ID_META_KEY,
]);

/** JSON à clés triées : l'ordre d'écriture des clés n'est pas du contenu. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source)
      .sort()
      .map((key) => [key, canonical(source[key])]),
  );
}

/** Une clé à `null` vaut une clé absente : c'est ainsi que l'app la retire. */
function contentKeys(
  meta: unknown,
  viewKeys: ReadonlySet<string>,
): Record<string, unknown> {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  return Object.fromEntries(
    Object.entries(meta).filter(
      ([key, value]) => value != null && !viewKeys.has(key),
    ),
  );
}

function observationMeta(meta: Record<string, unknown> | null | undefined) {
  const content = contentKeys(meta, VIEW_META_KEYS);
  // Les versions 3.1.12 et 3.1.13 déclaraient ce type par la seule interface.
  // Changer d'interface l'écrit alors dans `chronicleType` : même contenu.
  if (
    content[CHRONICLE_TYPE_META_KEY] === undefined &&
    meta?.[CHRONICLE_INTERFACE_META_KEY] === 'parcours'
  ) {
    content[CHRONICLE_TYPE_META_KEY] = 'parcours';
  }
  // Une liste d'annotations vidée équivaut à une chronique jamais annotée,
  // sauf si l'utilisateur y a écrit une synthèse ou une légende.
  const annotations = content[ANNOTATIONS_META_KEY] as
    | { items?: unknown }
    | undefined;
  if (Array.isArray(annotations?.items) && !annotations?.items.length) {
    const { summary, legend } = writeAnnotations(readAnnotations(content));
    if (!summary && !legend) delete content[ANNOTATIONS_META_KEY];
  }
  return content;
}

function protocolItems(items: unknown): unknown {
  if (!Array.isArray(items)) return items ?? null;
  return items.map((item) => ({
    id: item?.id ?? null,
    type: item?.type ?? null,
    name: item?.name ?? null,
    description: item?.description ?? null,
    action: item?.action ?? null,
    order: item?.order ?? null,
    meta: contentKeys(item?.meta, VIEW_ITEM_META_KEYS),
    children: protocolItems(item?.children ?? []),
  }));
}

function parseItems(items: string): unknown {
  try {
    return protocolItems(JSON.parse(items));
  } catch {
    // Protocole illisible : son texte reste comparable tel quel.
    return items;
  }
}

type Displayed = {
  observation: { meta?: Record<string, unknown> | null };
  protocol?: { items: string } | null;
};

const pick = (
  source: unknown,
  keep: (key: string) => boolean,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries((source ?? {}) as object).filter(([key]) => keep(key)),
  );

const isViewKey = (key: string) => VIEW_META_KEYS.has(key);
const isViewItemKey = (key: string) => VIEW_ITEM_META_KEYS.has(key);

function readItems(items: string | undefined): any[] {
  try {
    const parsed: unknown = JSON.parse(items ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Réglages de tracé d'un élément du protocole, enfants exclus. */
const itemDisplay = (item: any) => ({
  graphPreferences: item?.graphPreferences ?? null,
  meta: pick(item?.meta, isViewItemKey),
});

/** Tout ce que `contentHash` laisse de côté : vue, couleurs, tracés. */
function displayOf({ observation, protocol }: Displayed) {
  const items = new Map<string, any>();
  const visit = (list: any[]) => {
    for (const item of list) {
      if (item?.id != null) items.set(String(item.id), item);
      if (Array.isArray(item?.children)) visit(item.children);
    }
  };
  visit(readItems(protocol?.items));
  return { meta: pick(observation.meta, isViewKey), items };
}

/** Vrai si deux états d'une chronique ne se montrent pas de la même façon. */
export function sameDisplay(a: Displayed, b: Displayed): boolean {
  const text = (state: Displayed) => {
    const { meta, items } = displayOf(state);
    return JSON.stringify(
      canonical({
        meta: contentKeys(meta, new Set()),
        items: Object.fromEntries(
          [...items].map(([id, item]) => [id, itemDisplay(item)]),
        ),
      }),
    );
  };
  return text(a) === text(b);
}

/**
 * Le contenu d'une photographie, montré comme la chronique l'est maintenant.
 * Un élément du protocole qui n'existe plus garde les réglages photographiés.
 */
export function withDisplayOf(
  snapshot: ChronicleSnapshotV1,
  current: Displayed,
): ChronicleSnapshotV1 {
  if (sameDisplay(snapshot, current)) return snapshot;
  const now = displayOf(current);
  const { observation, protocol } = snapshot;
  const meta: Record<string, unknown> = {
    ...pick(observation.meta, (key) => !isViewKey(key)),
    ...now.meta,
  };
  // Déclaré par la seule interface (3.1.12 et 3.1.13) : le type est du contenu.
  const { [CHRONICLE_TYPE_META_KEY]: type } = observationMeta(observation.meta);
  if (type !== undefined) meta[CHRONICLE_TYPE_META_KEY] = type;

  const items = readItems(protocol?.items);
  const categories = new Set(items.map((item) => item?.id));
  const groupsOf = (list: any[]) => new Set(list.map(getCategoryGroup));
  const groups = groupsOf(items);
  const groupsNow = groupsOf(readItems(current.protocol?.items));
  const show = (item: any): any => {
    const shown = now.items.get(String(item?.id));
    const children = Array.isArray(item?.children)
      ? { children: item.children.map(show) }
      : {};
    const support = shown?.graphPreferences?.supportCategoryId;
    const group = shown?.graphPreferences?.supportGroupName?.trim();
    // Dessinée derrière une catégorie ou un groupe que l'annulation retire.
    if (
      !shown ||
      (support && !categories.has(support)) ||
      (group && groupsNow.has(group) && !groups.has(group))
    ) {
      return { ...item, ...children };
    }
    const { meta: old } = item;
    const itemMeta = {
      ...pick(old, (key) => !isViewItemKey(key)),
      ...pick(shown.meta, isViewItemKey),
    };
    return {
      ...pick(item, (key) => key !== 'graphPreferences' && key !== 'meta'),
      ...(shown.graphPreferences !== undefined && {
        graphPreferences: shown.graphPreferences,
      }),
      ...((old || Object.keys(itemMeta).length > 0) && { meta: itemMeta }),
      ...children,
    };
  };
  return {
    ...snapshot,
    observation: { ...observation, meta },
    protocol: protocol && {
      ...protocol,
      // Un protocole illisible reste tel quel.
      ...(items.length && { items: JSON.stringify(items.map(show)) }),
    },
  };
}

/**
 * Empreinte du contenu, pour savoir si la chronique a été modifiée à la main
 * depuis une intervention. Zoomer, changer une couleur ou une vue ne doit pas
 * passer pour une modification.
 */
export function contentHash(snapshot: SnapshotLike): string {
  const { observation, protocol } = snapshot;
  const readings = snapshot.readings
    .map((reading) => ({ reading, ms: new Date(reading.dateTime).getTime() }))
    .sort(
      (a, b) =>
        a.ms - b.ms ||
        (a.reading.sortOrder ?? a.reading.id ?? 0) -
          (b.reading.sortOrder ?? b.reading.id ?? 0) ||
        (a.reading.id ?? 0) - (b.reading.id ?? 0),
    )
    .map(({ reading, ms }) => [
      reading.type,
      reading.name ?? null,
      reading.description ?? null,
      ms,
      reading.sortOrder ?? null,
    ]);
  return createHash('sha256')
    .update(
      JSON.stringify(
        canonical({
          name: observation.name,
          description: observation.description ?? null,
          mode: observation.mode ?? null,
          meta: observationMeta(observation.meta),
          protocol: protocol
            ? {
                name: protocol.name ?? null,
                description: protocol.description ?? null,
                items: parseItems(protocol.items),
              }
            : null,
          readings,
        }),
      ),
    )
    .digest('hex');
}
