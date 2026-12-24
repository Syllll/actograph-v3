/**
 * Ajuster les relevés depuis le graphe : cibles, actions et plans.
 *
 * Voir `docs/features/ajuster-annoter-graphe.md`.
 * Tout est pur : le moteur du graphe reçoit les cibles et leurs bornes, le
 * front écrit le lot renvoyé par `planAdjust`.
 */
import type { RangeEditErrorCode, StateRanges } from '../utils/state-ranges';

/** Opération d'un lot de relevés, de tout type (`POST /observations/readings/batch`). */
export type ReadingBatchOperation =
  | {
      type: 'create';
      /** Clé locale : permet de retrouver la référence du relevé créé. */
      key: string;
      reading: {
        type: string;
        name: string | null;
        dateTime: Date;
        description?: string | null;
        sortOrder?: number | null;
      };
    }
  | {
      type: 'update';
      /** Référence du relevé (`getReadingRef`). */
      readingId: string;
      patch: { name?: string; dateTime?: Date; description?: string | null; sortOrder?: number | null };
    }
  | { type: 'delete'; readingId: string };

/** Un relevé déplaçable : changement d'état, fin explicite ou événement ponctuel. */
export interface AdjustMark {
  /** Référence du relevé (`getReadingRef`). */
  id: string;
  kind: 'change' | 'end' | 'event';
  categoryId: string;
  /** Observable du relevé (`end` : observable de l'état qui se termine). */
  observableName: string;
  /** État qui précède un changement, `null` s'il n'y en a pas. */
  previousObservableName: string | null;
  atMs: number;
  /**
   * Bornes incluses d'un déplacement. `minMs === maxMs === atMs` : non déplaçable.
   * `maxMs` vaut `Infinity` quand rien ne suit dans une chronique sans Fin.
   */
  minMs: number;
  maxMs: number;
}

/** Le corps d'un état, entre deux changements. */
export interface AdjustSegment {
  /** Identifiant de la plage (`StateRange.id`). */
  id: string;
  categoryId: string;
  observableName: string;
  startMs: number;
  /** `null` : état ouvert. */
  endMs: number | null;
  startMarkId: string | null;
  endMarkId: string | null;
  /** Déplacement en entier : bornes incluses du décalage. 0 et 0 : non déplaçable. */
  minDeltaMs: number;
  maxDeltaMs: number;
}

export interface AdjustCategory {
  categoryId: string;
  continuous: boolean;
  /** Observables d'état (continue) ou d'événement (discrète), dans l'ordre du protocole. */
  observableNames: string[];
}

export interface AdjustModel {
  ranges: StateRanges;
  marks: AdjustMark[];
  segments: AdjustSegment[];
  categories: AdjustCategory[];
  /** Intervalles où un relevé peut être posé : séances, pauses exclues. */
  spans: Array<{ startMs: number; endMs: number | null }>;
}

/** De quoi savoir où un relevé peut être posé. */
export type AdjustPlacement = Pick<AdjustModel, 'spans' | 'ranges'>;

export type AdjustAction =
  | { kind: 'move-mark'; markId: string; toMs: number }
  | {
      kind: 'move-segment';
      segmentId: string;
      deltaMs: number;
      /**
       * Chronique en dates seules, à donner dans ce cas : `deltaMs` est arrondi au
       * jour, et chaque bout change de jour civil dans ce fuseau (celui de
       * l'appareil s'il est absent) en gardant son heure. Midi reste midi, même
       * si un changement d'heure tombe entre les deux positions.
       */
      civilDays?: { timeZone?: string };
    }
  | { kind: 'change-observable'; segmentId: string; observableName: string }
  | { kind: 'switch-from'; categoryId: string; atMs: number; observableName: string }
  | { kind: 'delete-segment'; segmentId: string }
  | { kind: 'add-event'; categoryId: string; observableName: string; atMs: number }
  | { kind: 'delete-event'; markId: string };

export type AdjustRefusal =
  | 'unknown-target'
  | 'out-of-bounds'
  | 'in-pause'
  | 'no-change'
  | 'not-movable'
  | RangeEditErrorCode;

/** Ce qu'une action a écrit, pour le message et le libellé d'historique (traduits par l'interface). */
export interface AdjustSummary {
  /** Par exemple `move-mark`, `restore-original`, `annotation-add`. */
  code: string;
  counts: { created: number; updated: number; deleted: number };
  /** Valeurs du libellé : noms, instants en millisecondes. */
  params: Record<string, string | number>;
}

/** Ce que les annotations doivent suivre après l'action. */
export type AdjustFollow =
  | { kind: 'move'; categoryId: string; fromMs: number; toMs: number }
  | { kind: 'observable'; categoryId: string; from: string; to: string; startMs: number; endMs: number | null };

export type AdjustPlan =
  | { ok: true; operations: ReadingBatchOperation[]; summary: AdjustSummary; follow: AdjustFollow[] }
  | { ok: false; reason: AdjustRefusal };

export interface SnapAdjustTimeOptions {
  /** Durée d'un pixel à l'écran. */
  msPerPixel: number;
  /** Chronique en dates seules : accrochage au jour civil. */
  dateOnly: boolean;
  /** Instants des relevés des autres catégories. Sans effet en dates seules. */
  magnets: readonly number[];
  /** Portée de l'aimant, en pixels. */
  magnetPx: number;
  min: number;
  max: number;
  /** Dates seules : instant de départ, rendu si aucun jour n'est permis. */
  fromMs?: number;
  /** Fuseau de la chronique (jour civil, heures rondes) ; absent : celui de l'appareil. */
  timeZone?: string;
  /** Chronique en durées : instant zéro, à partir duquel les pas sont comptés. */
  originMs?: number;
}

/** Contenu d'un relevé, pour l'historique. */
export interface ReadingSnapshot {
  ref: string;
  type: string;
  name: string | null;
  ms: number;
  description: string | null;
  sortOrder: number | null;
  /** Références des relevés du même instant, lui compris, dans l'ordre. */
  simultaneous: string[];
}

/** Une action annulable. */
export interface HistoryEntry {
  id: string;
  /** Heure de l'action (millisecondes). */
  at: number;
  label: AdjustSummary;
  /** Relevés touchés seulement, avant et après. */
  readings?: { before: ReadingSnapshot[]; after: ReadingSnapshot[] };
  /** Clés de `meta` entières, avant et après (`undefined` : clé absente). */
  meta?: { before: Record<string, unknown>; after: Record<string, unknown> };
}

export interface HistoryState {
  entries: HistoryEntry[];
  /** Nombre d'actions appliquées : `entries[cursor - 1]` est la prochaine à annuler. */
  cursor: number;
  /** Ancienne référence → référence courante : relevé recréé, ou enregistré depuis. */
  aliases: Record<string, string>;
}

export type HistoryDirection = 'undo' | 'redo';

export type HistoryStep =
  | { ok: true; operations: ReadingBatchOperation[]; metaPatch: Record<string, unknown> | null; entry: HistoryEntry }
  | { ok: false; reason: 'empty' | 'stale' };

export const HISTORY_LIMIT = 100;
