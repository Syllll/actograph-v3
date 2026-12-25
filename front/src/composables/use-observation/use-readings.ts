/**
 * Use Readings Composable
 * 
 * This composable manages the loading, editing, and synchronization of readings
 * associated with an observation. It maintains both the initial state and 
 * current state of readings to track changes for synchronization.
 */

import { IReading, IObservation, ReadingTypeEnum } from '@services/observations/interface';
import { computed, reactive, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { readingService } from '@services/observations/reading.service';
import { v4 as uuidv4 } from 'uuid';
import { sameReading } from '@utils/reading-identity';
import { isObservationMutationBlocked, isObservationStale } from '@utils/observation-mutation-guard';
import { CHRONOMETER_T0 } from '@utils/chronometer.constants';
import {
  chronometerDateTimeFromElapsed,
  resolveChronometerStartDateTime,
} from '@utils/chronometer-start-datetime';
import { isWeb } from 'src/platform/runtime';
import { Notify } from 'quasar';
import { serviceT } from 'src/i18n/service-translate';
import { useWindowSync } from '../use-window-sync';
import {
  autoCorrectReadings as coreAutoCorrectReadings,
  findReadingsBeforeStart,
  getObservationTimeZone,
  getReadingRef,
  isManualEntry,
  rangeOperationsToBatch,
  type IAutoCorrectAction,
  type IReading as ICoreReading,
  type RangeOperation,
  type ReadingBatchOperation,
} from '@actograph/core';
import {
  localizeAutoCorrectAction,
  localizeAutoCorrectReadingName,
} from './auto-correct-i18n';

// Stateless object to store the initial readings (used for comparison during sync)
const stateless = {
  initialReadings: [] as IReading[],
}

// Reactive state that can be shared across component instances
const sharedState = reactive({
  currentReadings: [] as IReading[],
  selectedReading: null as IReading | null,
});

// Ensure we do not run multiple synchronization loops or overlapping syncs
let isSyncInFlight = false;
let saveFailed = false;
export const hasPendingReadingWrites = () => isSyncInFlight || saveFailed;
const synchronizationWaiters = new Set<{ resolve: () => void; reject: (error: unknown) => void }>();

/** Wait for the current request, including already queued synchronization passes. */
export const waitForPendingReadingSynchronization = (): Promise<void> => {
  if (!isSyncInFlight) return Promise.resolve();
  return new Promise((resolve, reject) => synchronizationWaiters.add({ resolve, reject }));
};
let syncPending = false;
let hasStartedSyncLoop = false;
let syncTimeoutId: number | null = null;

const READINGS_PAGE_SIZE = 1000;

const cloneReadingSnapshot = (reading: IReading): IReading => ({
  ...reading,
  dateTime: new Date(reading.dateTime),
  createdAt: reading.createdAt instanceof Date
    ? reading.createdAt
    : reading.createdAt
      ? new Date(reading.createdAt)
      : undefined,
  updatedAt: reading.updatedAt instanceof Date
    ? reading.updatedAt
    : reading.updatedAt
      ? new Date(reading.updatedAt)
      : undefined,
});

// Vue invalidates this snapshot synchronously for both inline edits and array
// changes. Idle timer ticks reuse it without cloning or traversing every row.
const synchronizationSnapshot = computed(() =>
  sharedState.currentReadings.map(cloneReadingSnapshot),
);
let lastUnchangedSnapshot: IReading[] | null = null;
let lastUnchangedObservationId: number | null = null;

// Numeric server IDs and string temporary IDs occupy separate keys. Keep both
// aliases, including the first match if legacy data contains duplicate IDs.
type ReadingIdentityIndex = Map<number | string, number>;

const indexReadingIdentity = (index: ReadingIdentityIndex, reading: IReading, position: number): void => {
  for (const identity of [reading.id, reading.tempId]) {
    if (!identity) continue;
    const previous = index.get(identity);
    if (previous === undefined || position < previous) index.set(identity, position);
  }
};

const indexReadingIdentities = (readings: IReading[]): ReadingIdentityIndex => {
  const index: ReadingIdentityIndex = new Map();
  readings.forEach((reading, position) => indexReadingIdentity(index, reading, position));
  return index;
};

const findReadingPosition = (index: ReadingIdentityIndex, reading: IReading): number => {
  const byId = reading.id ? index.get(reading.id) : undefined;
  const byTempId = reading.tempId ? index.get(reading.tempId) : undefined;
  // Match the previous array search when either alias identifies a row.
  if (byId === undefined) return byTempId ?? -1;
  return byTempId === undefined ? byId : Math.min(byId, byTempId);
};

const upsertInitialReadings = (readings: IReading[]): void => {
  let index = indexReadingIdentities(stateless.initialReadings);
  for (const reading of readings) {
    const snapshot = cloneReadingSnapshot(reading);
    const position = findReadingPosition(index, reading);
    const target = position >= 0 ? position : stateless.initialReadings.length;
    const previous = stateless.initialReadings[target];
    stateless.initialReadings[target] = snapshot;
    if ((previous?.id && previous.id !== snapshot.id)
      || (previous?.tempId && previous.tempId !== snapshot.tempId)) {
      // An alias was replaced, rather than just gaining its server ID.
      index = indexReadingIdentities(stateless.initialReadings);
    }
    indexReadingIdentity(index, snapshot, target);
  }
};

const removeInitialReadingsByIds = (ids: number[]): void => {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  stateless.initialReadings = stateless.initialReadings.filter(
    (reading) => !reading.id || !idSet.has(reading.id),
  );
};

// Garde pour n'installer qu'une seule fois la synchronisation inter-fenêtres.
let hasSetupWindowSync = false;

// Dans une fenêtre suiveuse (pop-out), on ne diffuse PAS les relevés tant que
// l'owner ne nous a pas hydratés. Cela évite que le chargement initial d'un
// pop-out (relevés persistés uniquement, via GET) n'écrase les relevés "vivants"
// non encore synchronisés détenus par la fenêtre principale.
let followerReadingsHydrated = false;

/**
 * Reconstruit les champs `Date` d'un relevé reçu via le bus inter-fenêtres
 * (les dates ayant été sérialisées en chaînes ISO lors du `postMessage`).
 */
const reconstructReadingDates = (reading: IReading): IReading => ({
  ...reading,
  dateTime: reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
  createdAt: reading.createdAt
    ? reading.createdAt instanceof Date
      ? reading.createdAt
      : new Date(reading.createdAt)
    : undefined,
  updatedAt: reading.updatedAt
    ? reading.updatedAt instanceof Date
      ? reading.updatedAt
      : new Date(reading.updatedAt)
    : undefined,
});

const readingDateTimeMs = (reading: IReading): number => {
  const date = reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime);
  const ms = date.getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

const sortReadingsByDateTime = (readings: IReading[]): IReading[] =>
  [...readings].sort((a, b) => readingDateTimeMs(a) - readingDateTimeMs(b));

/** À instant égal, Début passe avant les autres relevés et Fin après. */
const boundaryRank = (reading: IReading): number => {
  if (reading.type === ReadingTypeEnum.START) return 0;
  return reading.type === ReadingTypeEnum.STOP ? 2 : 1;
};

/**
 * Remet à leur place, parmi les relevés du même instant, ceux dont l'ordre est
 * donné (`positions`, par identifiant ou `tempId`) : un relevé supprimé puis
 * recréé retrouve son rang. Les autres gardent leur ordre.
 */
const placeAmongSimultaneous = (
  readings: IReading[],
  positions: ReadonlyMap<number | string, number>,
): IReading[] => {
  if (positions.size === 0) return readings;
  const positionOf = (reading: IReading) =>
    positions.get(reading.id ?? '') ?? positions.get(reading.tempId ?? '');
  const placed = readings
    .flatMap((reading) => {
      const position = positionOf(reading);
      return position === undefined ? [] : [{ reading, position }];
    })
    .sort((a, b) => boundaryRank(a.reading) - boundaryRank(b.reading) || a.position - b.position);
  const placedByMs = new Map<number, typeof placed>();
  for (const entry of placed) {
    const ms = readingDateTimeMs(entry.reading);
    placedByMs.set(ms, [...(placedByMs.get(ms) ?? []), entry]);
  }
  const result: IReading[] = [];
  const others = sortReadingsByDateTime(readings.filter((reading) => positionOf(reading) === undefined));
  for (const reading of others) {
    const waiting = placedByMs.get(readingDateTimeMs(reading)) ?? [];
    while (waiting.length > 0) {
      const [{ reading: candidate, position }] = waiting;
      const rank = boundaryRank(candidate) - boundaryRank(reading);
      if (rank > 0 || (rank === 0 && position > (reading.sortOrder ?? Number.MAX_SAFE_INTEGER))) break;
      result.push(candidate);
      waiting.shift();
    }
    result.push(reading);
  }
  // Le tri par instant qui suit est stable : le reste peut être mis à la fin.
  return [...result, ...[...placedByMs.values()].flat().map(({ reading }) => reading)];
};

export const useReadings = (options: {
  sharedStateFromObservation: any,
  updateTimeFromSource?: () => void,
}) => {
  const { t, d } = useI18n();
  const observationSharedState = options.sharedStateFromObservation;
  const { updateTimeFromSource } = options;
  const requireWritable = () => {
    const id = observationSharedState.currentObservation?.id;
    if (isObservationStale(id) || (isWeb && !windowSync.canEdit(id))) {
      throw new Error('Read-only observation');
    }
  };

  const applyChronologicalOrder = (normalizeOrder = true) => {
    sharedState.currentReadings = sortReadingsByDateTime(sharedState.currentReadings);
    if (normalizeOrder) {
      sharedState.currentReadings.forEach((reading, index) => {
        reading.sortOrder = index;
      });
    }
    if (sharedState.selectedReading) {
      sharedState.selectedReading = sharedState.currentReadings.find(
        (reading) => sameReading(reading, sharedState.selectedReading),
      ) ?? null;
    }
  };

  const methods = {
    /**
     * Loads all readings associated with the provided observation
     * 
     * @param observation - The observation whose readings should be loaded
     * @returns Promise that resolves when readings are loaded
     */
    loadReadings: async (observation: IObservation, shouldApply: () => boolean = () => true) => {
      if (!shouldApply()) return;
      const readings: IReading[] = [];
      let offset = 0;
      let totalCount = Number.POSITIVE_INFINITY;

      while (offset < totalCount) {
        if (!shouldApply()) return;
        const page = await readingService.findWithPagination(
          {
            offset,
            limit: READINGS_PAGE_SIZE,
            order: 'ASC',
            orderBy: 'dateTime',
          },
          {
            observationId: observation.id,
          },
        );
        if (!shouldApply()) return;
        readings.push(...page.results);
        totalCount = page.count;
        if (page.results.length === 0) {
          break;
        }
        offset += page.results.length;
      }
      
      // Convert dateTime strings to Date objects
      const readingsWithDates = readings.map((reading: IReading) => ({
        ...reading,
        dateTime: reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
        createdAt: reading.createdAt instanceof Date 
          ? reading.createdAt 
          : reading.createdAt 
            ? new Date(reading.createdAt)
            : undefined,
        updatedAt: reading.updatedAt instanceof Date 
          ? reading.updatedAt 
          : reading.updatedAt 
            ? new Date(reading.updatedAt)
            : undefined,
      }));
      
      if (!shouldApply()) return;
      sharedState.selectedReading = null;
      if (isWeb) saveFailed = false;
      // Opening a legacy chronicle must not trigger a write for every row.
      stateless.initialReadings = readingsWithDates.map(cloneReadingSnapshot);
      sharedState.currentReadings = readingsWithDates;
      applyChronologicalOrder(false);
    },
    
    /**
     * Synchronizes the current readings state with the backend
     * 
     * This method:
     * 1. Identifies new readings to be created
     * 2. Identifies existing readings that need updating
     * 3. Identifies readings that have been deleted
     * 4. Performs the appropriate API calls with retry logic
     * 5. Updates the initial readings state to match the current state
     * 
     * @returns Promise that resolves when synchronization is complete
     */
    synchronizeReadings: async () => {
      if (isWeb && (!windowSync.isOwner || !windowSync.canEdit(observationSharedState.currentObservation?.id))) return;
      if (isObservationMutationBlocked(options.sharedStateFromObservation.currentObservation?.id)) return;
      if (isSyncInFlight) {
        syncPending = true;
        return;
      }
      const syncObservationId = options.sharedStateFromObservation.currentObservation?.id ?? null;
      if (syncObservationId === null) {
        return;
      }
      const currentReadings = synchronizationSnapshot.value;
      if (currentReadings === lastUnchangedSnapshot && syncObservationId === lastUnchangedObservationId) {
        return;
      }
      isSyncInFlight = true;
      try {
      const isStaleSync = () =>
        syncObservationId !== (options.sharedStateFromObservation.currentObservation?.id ?? null);

      if (isStaleSync()) {
        return;
      }

      const initialIndex = indexReadingIdentities(stateless.initialReadings);
      const currentIndex = indexReadingIdentities(currentReadings);
      // Find the differences between the initial readings and the current readings:
      
      // 1. Find new readings (present in currentReadings but not in initialReadings)
      const newReadings = currentReadings.filter(
        // For each current reading, check if it has a tempId or an id
        // If it has a tempId, check if it is present in the initial readings
        // If it has an id, check if it is present in the initial readings
        (current) => findReadingPosition(initialIndex, current) < 0
      );

      // 2. Find updated readings (present in both, but with property changes)
      const updatedReadings = currentReadings.filter((current) => {
        const initialReading = stateless.initialReadings[findReadingPosition(initialIndex, current)];
        if (!initialReading) {
          return false;
        }
        // Compare properties to detect changes
        // For dateTime, compare timestamps (getTime()) instead of object references
        const currentDateTime = current.dateTime instanceof Date ? current.dateTime.getTime() : new Date(current.dateTime).getTime();
        const initialDateTime = initialReading.dateTime instanceof Date ? initialReading.dateTime.getTime() : new Date(initialReading.dateTime).getTime();
        
        const hasChanged = (
          current.name !== initialReading.name ||
          current.description !== initialReading.description ||
          current.type !== initialReading.type ||
          currentDateTime !== initialDateTime ||
          current.sortOrder !== initialReading.sortOrder
        );
        if (hasChanged) {
          return current;
        }
        return false;
      });

      // 3. Find deleted readings (present in initialReadings but not in currentReadings)
      const deletedReadings = stateless.initialReadings.filter(
        (initial) => {
          return findReadingPosition(currentIndex, initial) < 0;
        }
      );

      // Only a comparison with no outstanding changes may enable the idle
      // shortcut. Failed or partially acknowledged requests must be retried.
      if (newReadings.length === 0 && updatedReadings.length === 0 && deletedReadings.length === 0) {
        if (isWeb) saveFailed = false;
        lastUnchangedSnapshot = currentReadings;
        lastUnchangedObservationId = syncObservationId;
        return;
      }

      const maxTryCount = 3; // Maximum number of retry attempts
      
      /**
       * Helper function to implement retry logic with exponential backoff
       * 
       * @param operation - The async operation to execute with retry
       * @param operationName - Name of the operation for logging
       */
      const executeWithRetry = async <T>(operation: () => Promise<T>, operationName: string): Promise<T> => {
        let tryCount = 0;
        while (tryCount < maxTryCount) {
          if (isWeb && (isStaleSync() || !windowSync.canEdit(syncObservationId))) {
            throw new Error('Observation closed');
          }
          try {
            const result = await operation();
            return result; // Success, exit the function
          } catch (error) {
            tryCount++;
            console.error(`Error in ${operationName} (attempt ${tryCount}/${maxTryCount}):`, error);
            if (tryCount >= maxTryCount) {
              console.error(`Max retries reached for ${operationName}. Giving up.`);
              throw error as any; // Re-throw the error after max retries
            }
            // Wait before retrying (exponential backoff)
            await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, tryCount - 1)));
          }
        }
        // This should be unreachable, but TypeScript needs a fallback
        throw new Error(`Unreachable: executeWithRetry exited loop without returning for ${operationName}`);
      };

      // Update existing readings with retry logic
      // Only update readings that have an id (persisted readings)
      const readingsToUpdate = updatedReadings.filter((reading): reading is IReading & { id: number } => !!reading.id);
      if (readingsToUpdate.length > 0) {
        const obsId = syncObservationId;
        await executeWithRetry(
          () => readingService.updateMany({
            observationId: obsId,
            readings: readingsToUpdate.map((reading) => ({
              id: reading.id,
              name: reading.name,
              description: reading.description,
              type: reading.type,
              dateTime: reading.dateTime,
              tempId: reading.tempId,
              sortOrder: reading.sortOrder,
            })),
          }),
          'updating readings'
        );
        if (isStaleSync()) {
          return;
        }
        upsertInitialReadings(readingsToUpdate);
      }

      // Persist shifted positions before inserting a copy. If insertion fails,
      // the surviving rows keep their relative order without colliding with it.
      // Create new readings with retry logic
      if (newReadings.length > 0) {
        const obsId = syncObservationId;
        const created = await executeWithRetry(
          () => readingService.createMany({
            observationId: obsId,
            readings: newReadings,
          }),
          'creating new readings'
        );
        if (isStaleSync()) {
          return;
        }
        // Merge server-assigned IDs into local state using tempId
        if (Array.isArray(created)) {
          const sentIndex = indexReadingIdentities(newReadings);
          // Rebuild after the request: local rows may have moved or disappeared.
          const localIndex = indexReadingIdentities(sharedState.currentReadings);
          const acknowledgedReadings: IReading[] = [];
          for (const createdReading of created) {
            if (!createdReading?.tempId) continue;
            const sentPosition = sentIndex.get(createdReading.tempId);
            const sentReading = sentPosition === undefined ? undefined : newReadings[sentPosition];
            // Track even a row deleted locally during POST, so the next sync
            // removes its server copy instead of resurrecting it on reopening.
            if (sentReading) acknowledgedReadings.push({ ...sentReading, id: createdReading.id });
            const idx = localIndex.get(createdReading.tempId);
            if (idx !== undefined) {
              sharedState.currentReadings[idx] = {
                ...sharedState.currentReadings[idx],
                id: createdReading.id,
                // keep tempId for correlation; server also returns createdAt/updatedAt
                createdAt: createdReading.createdAt ?? sharedState.currentReadings[idx].createdAt,
                updatedAt: createdReading.updatedAt ?? sharedState.currentReadings[idx].updatedAt,
              } as IReading;
              if (sameReading(sharedState.selectedReading, sharedState.currentReadings[idx])) {
                sharedState.selectedReading = sharedState.currentReadings[idx];
              }
            }
          }
          upsertInitialReadings(acknowledgedReadings);
        }
      }

      // Delete readings with retry logic (only those that have a persisted id)
      const deletablesWithId = deletedReadings.filter(r => !!r.id);
      if (deletablesWithId.length > 0) {
        const obsId = syncObservationId;
        await executeWithRetry(
          () => readingService.deleteMany({
            observationId: obsId,
            ids: deletablesWithId.map((reading) => reading.id as number),
          }),
          'deleting readings'
        );
        if (isStaleSync()) {
          return;
        }
        removeInitialReadingsByIds(
          deletablesWithId.map((reading) => reading.id as number),
        );
      }

      if (isWeb) saveFailed = false;
      // Only acknowledge the snapshots actually sent. Edits/additions performed
      // while a request is in flight must still be sent by the next sync.
      } catch (error) {
        if (isWeb && !saveFailed && windowSync.canEdit(syncObservationId)) {
          saveFailed = true;
          Notify.create({ type: 'negative', message: serviceT('observationTabs.saveFailed') });
        }
        for (const waiter of synchronizationWaiters) waiter.reject(error);
        synchronizationWaiters.clear();
        throw error;
      } finally {
        isSyncInFlight = false;
        if (syncPending) {
          syncPending = false;
          void methods.synchronizeReadings().catch(() => undefined);
        }
        if (!isSyncInFlight) {
          for (const waiter of synchronizationWaiters) waiter.resolve();
          synchronizationWaiters.clear();
        }
      }
    },
    
    /** Enregistre les saisies locales en attente : ensuite, chaque relevé a son identifiant. */
    settleReadings: async (): Promise<void> => {
      await methods.synchronizeReadings();
      await waitForPendingReadingSynchronization();
    },

    /**
     * Creates a new reading object with the specified properties
     *
     * In calendar mode, if `elapsedTime` is provided, `currentDate` must also be provided
     * for a correct `dateTime` computation.
     *
     * @param options - Optional properties for the new reading
     * @returns A new reading object
     */
    createReading: (options: {
      name?: string;
      description?: string;
      type?: ReadingTypeEnum;
      dateTime?: Date;
      categoryName?: string;
      observableName?: string;
      observableDescription?: string;
      currentDate?: Date;
      elapsedTime?: number;
    } = {}) => {
      // Create base reading with default values
      const newReading: Partial<IReading> = {
        tempId: uuidv4(),
        name: options.name ?? t('readings.defaultNewReading'),
        description: options.description || '',
        type: options.type || ReadingTypeEnum.DATA,
        dateTime: options.dateTime || new Date(),
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      // If category and observable information is provided, use it for naming
      if (options.categoryName && options.observableName) {
        newReading.name = `${options.observableName}`;
        if (options.observableDescription) {
          newReading.description = options.observableDescription;
        }
      }
      
      // Chronometer: always t0 + elapsed. `currentDate || new Date()` is wall
      // clock (~37 years from t0 → "13748j" in the table). Calendar still uses
      // currentDate as absolute time (do not add elapsed, that double-counts).
      const isChronometerMode = observationSharedState?.currentObservation?.mode === 'chronometer';
      if (options.dateTime) {
        if (isChronometerMode) {
          const t0Ms = CHRONOMETER_T0.getTime();
          newReading.dateTime = new Date(Math.max(options.dateTime.getTime(), t0Ms));
        }
      } else if (isChronometerMode) {
        const elapsed = options.elapsedTime ?? observationSharedState.elapsedTime ?? 0;
        newReading.dateTime = chronometerDateTimeFromElapsed(elapsed);
      } else if (options.elapsedTime !== undefined && options.currentDate) {
        newReading.dateTime = new Date(options.currentDate.getTime());
      }

      // add the reading to the current readings
      //sharedState.currentReadings.push(newReading as IReading);

      return newReading as IReading;
    },
    
    /**
     * Adds a reading to the current readings list.
     * Inserts after an explicit `insertAfter` for manual copies. Live captures
     * append in arrival order, independently of the table selection.
     */
    addReading: (
      options: IReading | {
        name?: string;
        description?: string;
        type?: ReadingTypeEnum;
        dateTime?: Date;
        categoryName?: string;
        observableName?: string;
        observableDescription?: string;
        currentDate?: Date;
        elapsedTime?: number;
      } = {},
      insertAfter?: IReading | null,
    ) => {
      requireWritable();
      // Les boutons peuvent fournir l'heure du dernier tick, déjà périmée
      // après suspension de l'onglet. Les dates explicites et la vidéo priment.
      const current = observationSharedState.currentObservation;
      if (isWeb && observationSharedState.isPlaying && !isManualEntry(current)
        && !(current?.mode === 'chronometer' && current.videoPath)
        && !('id' in options) && !options.dateTime) {
        updateTimeFromSource?.();
        options = {
          ...options,
          currentDate: observationSharedState.currentDate,
          elapsedTime: observationSharedState.elapsedTime,
        };
      }
      // Determine if we are adding an existing reading object or creating a new one
      const readingToAdd = 'id' in options 
        ? options as IReading 
        : methods.createReading(options);
      
      const after = insertAfter;
      if (after) {
        const selectedIndex = sharedState.currentReadings.findIndex(
          (r: IReading) =>
            (after.id != null && r.id === after.id) ||
            (after.tempId != null && r.tempId === after.tempId) ||
            r === after,
        );
        
        if (selectedIndex !== -1) {
          sharedState.currentReadings.splice(selectedIndex + 1, 0, readingToAdd);
          applyChronologicalOrder();
          return readingToAdd;
        }
      }

      sharedState.currentReadings.push(readingToAdd);
      applyChronologicalOrder();
      return readingToAdd;
    },

    sortReadingsChronologically: () => {
      requireWritable();
      applyChronologicalOrder();
    },

    /** Copy an explicit row, otherwise the selection or the last reading. */
    addManualReading: (explicitSource?: IReading) => {
      const source = explicitSource
        ? sharedState.currentReadings.find((reading) => sameReading(reading, explicitSource))
        : sharedState.currentReadings.find((reading) => sameReading(reading, sharedState.selectedReading))
          ?? sharedState.currentReadings[sharedState.currentReadings.length - 1];
      // Never silently copy another row if a local source disappeared meanwhile.
      if (explicitSource && !source) throw new RangeError('Reading source is no longer available');
      const followsManualBoundary = isManualEntry(observationSharedState.currentObservation)
        && source && source.type !== ReadingTypeEnum.DATA;
      const reading = source
        ? methods.addReading({
          name: followsManualBoundary ? t('readings.defaultNewReading') : source.name,
          description: followsManualBoundary ? undefined : source.description,
          type: followsManualBoundary ? ReadingTypeEnum.DATA : source.type,
          dateTime: new Date(source.dateTime),
        }, source)
        : methods.addReading({
          currentDate: observationSharedState.currentDate || undefined,
          elapsedTime: observationSharedState.elapsedTime ?? 0,
        });
      sharedState.selectedReading = reading;
      return reading;
    },

    /**
     * Replaces one reading by identity so Vue/q-table virtual-scroll sees a new
     * object (in-place field mutation does not refresh recycled rows).
     */
    updateReading: (
      identity: { id?: number; tempId?: string | null },
      patch: Partial<IReading>,
    ) => {
      requireWritable();
      const idx = sharedState.currentReadings.findIndex((reading) => (
        (identity.id != null && reading.id === identity.id)
        || (Boolean(identity.tempId) && reading.tempId === identity.tempId)
      ));
      if (idx === -1) return;
      sharedState.currentReadings[idx] = {
        ...sharedState.currentReadings[idx],
        ...patch,
        updatedAt: new Date(),
      };
      applyChronologicalOrder();
    },

    /**
     * Recule le début de la chronique : le premier START prend la date donnée
     * et passe avant les relevés du même instant.
     */
    moveStartTo: (dateTime: Date) => {
      requireWritable();
      const start = findReadingsBeforeStart(sharedState.currentReadings as ICoreReading[])?.start;
      if (!start) return;
      const isStart = (reading: IReading) => sameReading(reading, start as unknown as IReading);
      const moved = sharedState.currentReadings.filter(isStart)
        .map((reading) => ({ ...reading, dateTime: new Date(dateTime), updatedAt: new Date() }));
      sharedState.currentReadings = [...moved, ...sharedState.currentReadings.filter((reading) => !isStart(reading))];
      applyChronologicalOrder();
    },

    /**
     * Applique un lot d'opérations de tout type en une seule transaction côté
     * API, puis reflète le résultat dans les relevés chargés. Les écritures
     * locales en attente sont d'abord synchronisées : le lot ne désigne que
     * des relevés persistés. En cas d'erreur, rien n'est écrit ni modifié
     * localement. Rend la référence (`getReadingRef`) de chaque relevé créé,
     * par clé de création.
     */
    applyReadingsBatch: async (
      operations: readonly ReadingBatchOperation[],
    ): Promise<{ createdRefs: Record<string, string> }> => {
      requireWritable();
      if (operations.length === 0) return { createdRefs: {} };
      const observationId = observationSharedState.currentObservation?.id;
      if (!observationId) throw new Error('No observation loaded');
      if (isObservationMutationBlocked(observationId)) throw new Error('Read-only observation');
      await methods.settleReadings();
      if (observationSharedState.currentObservation?.id !== observationId) throw new Error('Observation closed');

      const byRef = new Map<string, IReading>();
      sharedState.currentReadings.forEach((reading, index) => {
        byRef.set(getReadingRef(reading, index), reading);
        if (reading.id != null) byRef.set(`id:${reading.id}`, reading);
        if (reading.tempId) byRef.set(`tmp:${reading.tempId}`, reading);
      });
      const persisted = (ref: string): IReading & { id: number } => {
        const reading = byRef.get(ref);
        if (!reading?.id) throw new RangeError(`Reading not persisted: ${ref}`);
        return reading as IReading & { id: number };
      };

      /** Place voulue parmi les relevés du même instant, par identifiant ou `tempId`. */
      const positions = new Map<number | string, number>();
      const tempIdByKey = new Map<string, string>();
      const create = operations.flatMap((operation) => {
        if (operation.type !== 'create') return [];
        const { name, type, dateTime, description, sortOrder } = operation.reading;
        const tempId = uuidv4();
        tempIdByKey.set(operation.key, tempId);
        if (sortOrder != null) positions.set(tempId, sortOrder);
        return [{
          name: name ?? '',
          type: type as ReadingTypeEnum,
          dateTime,
          tempId,
          description: description ?? '',
          ...(sortOrder != null ? { sortOrder } : {}),
        }];
      });
      const update = operations.flatMap((operation) => {
        if (operation.type !== 'update') return [];
        const reading = persisted(operation.readingId);
        const { name, dateTime, description, sortOrder } = operation.patch;
        if (sortOrder != null) positions.set(reading.id, sortOrder);
        return [{
          id: reading.id,
          name: name ?? reading.name ?? '',
          // Une description retirée s'écrit vide : absente, elle ne serait pas modifiée.
          description: description === undefined ? reading.description : description ?? '',
          type: reading.type,
          dateTime: dateTime ?? new Date(reading.dateTime),
          ...(sortOrder != null ? { sortOrder } : {}),
        }];
      });
      const deleteIds = operations.flatMap((operation) =>
        operation.type === 'delete' ? [persisted(operation.readingId).id] : []);

      const result = await readingService.applyBatch({ observationId, create, update, delete: deleteIds });

      const createdByTempId = new Map(result.created.map((reading) => [reading.tempId, reading]));
      const createdRefs: Record<string, string> = {};
      let createdIndex = 0;
      for (const [key, tempId] of tempIdByKey) {
        const reading = createdByTempId.get(tempId) ?? result.created[createdIndex];
        createdIndex += 1;
        if (reading) createdRefs[key] = getReadingRef(reading);
      }
      if (observationSharedState.currentObservation?.id !== observationId) return { createdRefs };

      const hydrate = (reading: IReading): IReading => ({
        ...reading,
        dateTime: new Date(reading.dateTime),
        createdAt: reading.createdAt ? new Date(reading.createdAt) : undefined,
        updatedAt: reading.updatedAt ? new Date(reading.updatedAt) : undefined,
      });
      const deleted = new Set(result.deletedIds);
      const updatedById = new Map(result.updated.map((reading) => [reading.id, hydrate(reading)]));
      const next = [
        ...sharedState.currentReadings
          .filter((reading) => reading.id == null || !deleted.has(reading.id))
          .map((reading) => {
            const updated = reading.id != null ? updatedById.get(reading.id) : undefined;
            return updated
              ? {
                ...reading,
                name: updated.name,
                description: updated.description,
                dateTime: updated.dateTime,
                updatedAt: updated.updatedAt,
              }
              : reading;
          }),
        ...result.created.map(hydrate),
      ];
      sharedState.currentReadings = placeAmongSimultaneous(next, positions);
      removeInitialReadingsByIds(result.deletedIds);
      upsertInitialReadings([...updatedById.values(), ...result.created.map(hydrate)]);
      if (sharedState.selectedReading?.id != null && deleted.has(sharedState.selectedReading.id)) {
        sharedState.selectedReading = null;
      }
      applyChronologicalOrder();
      return { createdRefs };
    },

    /**
     * Applique les opérations d'un plan de plage (`planRangeEdit`,
     * `planRangeDelete`) par `applyReadingsBatch`.
     */
    applyRangeOperations: async (operations: RangeOperation[]): Promise<void> => {
      await methods.applyReadingsBatch(rangeOperationsToBatch(operations));
    },

    removeAllReadings: () => {
      requireWritable();
      sharedState.currentReadings = [];
      sharedState.selectedReading = null;
    },
    
    /**
     * Removes a reading from the current readings
     * 
     * This method supports removing readings by:
     * - ID (for persisted readings)
     * - tempId (for newly created readings that haven't been saved yet)
     * - Reading object (will use id or tempId from the object)
     * 
     * @param readingIdOrObject - The ID, tempId, or reading object to remove
     * @returns true if the reading was removed, false otherwise
     */
    removeReading: (readingIdOrObject: any) => {
      requireWritable();
      // If no parameter provided, try to use the selected reading
      if (!readingIdOrObject) {
        if (!sharedState.selectedReading) return false;
        readingIdOrObject = sharedState.selectedReading;
      }
      
      // Determine what identifier to use for removal
      let idToFind: any = null;
      let tempIdToFind: string | null = null;
      
      // If it's a reading object, extract id or tempId
      if (typeof readingIdOrObject === 'object' && readingIdOrObject !== null) {
        idToFind = readingIdOrObject.id;
        tempIdToFind = readingIdOrObject.tempId || null;
      } else {
        // Assume it's an id (legacy support)
        idToFind = readingIdOrObject;
      }
      
      // Find the reading in the array by id or tempId
      const index = sharedState.currentReadings.findIndex(
        (r: IReading) => {
          // Match by id if both have id
          if (idToFind && r.id && r.id === idToFind) {
            return true;
          }
          // Match by tempId if both have tempId
          if (tempIdToFind && r.tempId && r.tempId === tempIdToFind) {
            return true;
          }
          // Match by reference (same object)
          if (typeof readingIdOrObject === 'object' && r === readingIdOrObject) {
            return true;
          }
          return false;
        }
      );
      
      // Remove the reading if found
      if (index !== -1) {
        sharedState.currentReadings.splice(index, 1);
        
        // Clear the selection if we removed the selected reading
        // Check by id, tempId, or reference
        if (sharedState.selectedReading) {
          const isSelectedReading = 
            (idToFind && sharedState.selectedReading.id === idToFind) ||
            (tempIdToFind && sharedState.selectedReading.tempId === tempIdToFind) ||
            (typeof readingIdOrObject === 'object' && sharedState.selectedReading === readingIdOrObject);
          
          if (isSelectedReading) {
            sharedState.selectedReading = null;
          }
        }
        
        applyChronologicalOrder();
        return true;
      }
      
      return false;
    },
    
    /**
     * Sets the selected reading
     *
     * @param reading - The reading to select, or null to clear selection
     */
    selectReading: (reading: IReading | null) => {
      sharedState.selectedReading = reading
        ? sharedState.currentReadings.find((candidate) => sameReading(candidate, reading)) ?? null
        : null;
    },

    /**
     * Propage le renommage d'un observable du protocole vers les relevés existants.
     *
     * Les relevés (IReading) stockent le nom de l'observable sous forme de chaîne
     * (pas de référence par id), donc renommer un observable dans le protocole ne
     * met pas à jour les relevés déjà enregistrés avec l'ancien nom. Sans ça,
     * l'onglet Observations continue d'afficher l'ancien nom en rouge (non reconnu).
     *
     * Seuls les relevés de type DATA sont concernés (START/STOP/PAUSE utilisent
     * des libellés fixes, pas le nom d'un observable).
     *
     * @param oldName - Ancien nom de l'observable
     * @param newName - Nouveau nom de l'observable
     */
    renameObservableReadings: async (oldName: string, newName: string) => {
      requireWritable();
      if (!oldName || !newName || oldName === newName) return;

      let renamed = false;
      sharedState.currentReadings.forEach((reading) => {
        if (reading.type === ReadingTypeEnum.DATA && reading.name === oldName) {
          reading.name = newName;
          reading.updatedAt = new Date();
          renamed = true;
        }
      });

      if (renamed) {
        await methods.synchronizeReadings();
      }
    },

    /** Supprime les relevés qui portent l'un de ces noms d'observable. */
    removeObservableReadings: async (names: readonly string[]) => {
      requireWritable();
      const removed = new Set(names);
      const kept = sharedState.currentReadings.filter(
        (reading) => reading.type !== ReadingTypeEnum.DATA || !removed.has(reading.name ?? ''),
      );
      if (kept.length === sharedState.currentReadings.length) return;
      sharedState.currentReadings = kept;
      const { selectedReading } = sharedState;
      if (selectedReading && !kept.some((reading) => sameReading(reading, selectedReading))) {
        sharedState.selectedReading = null;
      }
      await methods.synchronizeReadings();
    },

    /**
     * Reflète localement un renommage de relevés déjà fait par le serveur
     * (renommage d'une catégorie à fin explicite : l'API renomme l'observable
     * de fin et ses relevés dans la même transaction). Les relevés courants et
     * l'instantané de synchronisation sont renommés ensemble : aucun envoi au
     * serveur, et une modification ultérieure n'y renverra pas l'ancien nom.
     */
    applyServerReadingsRename: (oldName: string, newName: string) => {
      if (!oldName || !newName || oldName === newName) return;
      const rename = (reading: IReading) => {
        if (reading.type === ReadingTypeEnum.DATA && reading.name === oldName) {
          reading.name = newName;
        }
      };
      sharedState.currentReadings.forEach(rename);
      stateless.initialReadings.forEach(rename);
    },

    /**
     * Copies the protocol observable description onto existing DATA readings.
     *
     * A reading stores its own description (copied from the button at click
     * time, then optionally edited in the table). When the protocol text
     * changes, we only update rows that are still empty or still equal to the
     * previous protocol text. Hand-written comments stay as-is.
     */
    updateObservableReadingsDescription: async (
      observableName: string,
      previousDescription: string,
      newDescription: string,
    ) => {
      requireWritable();
      const previousTrimmed = previousDescription.trim();
      const newTrimmed = newDescription.trim();
      if (!observableName || !newTrimmed || previousTrimmed === newTrimmed) {
        return;
      }

      let updated = false;
      sharedState.currentReadings.forEach((reading) => {
        if (reading.type !== ReadingTypeEnum.DATA || reading.name !== observableName) {
          return;
        }
        const readingTrimmed = (reading.description || '').trim();
        const stillProtocolText =
          readingTrimmed === '' || readingTrimmed === previousTrimmed;
        if (!stillProtocolText) {
          return;
        }
        reading.description = newDescription;
        reading.updatedAt = new Date();
        updated = true;
      });

      if (updated) {
        await methods.synchronizeReadings();
      }
    },

    /** `at` : instant du Début d'une chronique en dates ; maintenant par défaut. */
    addStartReading: async (at?: Date) => {
      const isChronometerMode = observationSharedState.currentObservation?.mode === 'chronometer';

      if (isChronometerMode) {
        methods.addReading({
          name: t('readings.defaultChronicleStart'),
          type: ReadingTypeEnum.START,
          dateTime: resolveChronometerStartDateTime(
            sharedState.currentReadings,
            observationSharedState.elapsedTime || 0,
          ),
        });
      } else {
        methods.addReading({
          name: t('readings.defaultChronicleStart'),
          type: ReadingTypeEnum.START,
          currentDate: at ?? (observationSharedState.currentDate || new Date()),
          elapsedTime: observationSharedState.elapsedTime || 0,
        });
      }
    },
    addStopReading: async () => {
      const isChronometerMode = observationSharedState.currentObservation?.mode === 'chronometer';
      if (isChronometerMode) {
        methods.addReading({
          name: t('readings.defaultChronicleEnd'),
          type: ReadingTypeEnum.STOP,
          elapsedTime: observationSharedState.elapsedTime || 0,
        });
      } else {
        methods.addReading({
          name: t('readings.defaultChronicleEnd'),
          type: ReadingTypeEnum.STOP,
          currentDate: observationSharedState.currentDate || new Date(),
          elapsedTime: observationSharedState.elapsedTime || 0,
        });
      }
    },
    // Bug 2b.2 : En mode vidéo, ne pas enregistrer les événements pause
    addPauseStartReading: async () => {
      const isVideoMode = observationSharedState?.currentObservation?.mode === 'chronometer'
        && !!observationSharedState?.currentObservation?.videoPath;
      if (isVideoMode) return;
      methods.addReading({
        name: t('readings.defaultPauseStart'),
        type: ReadingTypeEnum.PAUSE_START,
        currentDate: observationSharedState.currentDate || new Date(),
        elapsedTime: observationSharedState.elapsedTime || 0,
      });
    },
    addPauseEndReading: async () => {
      const isVideoMode = observationSharedState?.currentObservation?.mode === 'chronometer'
        && !!observationSharedState?.currentObservation?.videoPath;
      if (isVideoMode) return;
      methods.addReading({
        name: t('readings.defaultPauseEnd'),
        type: ReadingTypeEnum.PAUSE_END,
        currentDate: observationSharedState.currentDate || new Date(),
        elapsedTime: observationSharedState.elapsedTime || 0,
      });
    },

    /**
     * Corrige automatiquement les relevés, séance par séance (un START qui suit un STOP
     * ouvre une nouvelle séance) :
     * 1. Trie les relevés par ordre croissant d'horodatage
     * 2. Supprime les START et STOP en double dans une même séance
     * 3. Place START au début de la séance et STOP à la fin :
     *    - Si STOP n'est pas le plus tardif, le repositionne après le dernier relevé (+ 1ms)
     *    - Sans STOP, en crée un après le dernier relevé (+ 1ms)
     * 4. Vérifie que chaque pause a un début et une fin, ajoute l'élément manquant si nécessaire
     * 
     * @param applyCorrections - Si true, applique les corrections directement. Si false, retourne seulement les actions proposées
     * @returns Objet contenant la liste des actions proposées et les relevés corrigés (si applyCorrections est true)
     */
    autoCorrectReadings: (
      applyCorrections = false,
      stopDateTime?: Date,
    ): {
      actions: IAutoCorrectAction[];
      correctedReadings: IReading[];
      invalidReadings: IReading[];
    } => {
      if (applyCorrections) requireWritable();
      const readings = [...sharedState.currentReadings];
      
      // Use shared auto-correction function
      const result = coreAutoCorrectReadings(readings, applyCorrections);
      // These are references to our original frontend readings, not synthesized core rows.
      const invalidReadings = result.invalidReadings as IReading[];
      if (invalidReadings.length > 0) return { actions: result.actions, correctedReadings: [], invalidReadings };
      if (applyCorrections && stopDateTime) {
        // Une chronique peut avoir plusieurs séances : la fin saisie est celle de la dernière.
        const stops = result.correctedReadings.filter((reading) => reading.type === ReadingTypeEnum.STOP);
        const stop = stops[stops.length - 1];
        const lastTime = Math.max(...result.correctedReadings
          .filter((reading) => reading !== stop)
          .map((reading) => new Date(reading.dateTime).getTime()));
        if (!Number.isFinite(stopDateTime.getTime()) || stopDateTime.getTime() <= lastTime) {
          throw new RangeError('End time must follow all corrected readings');
        }
        if (stop) stop.dateTime = new Date(stopDateTime);
      }

      const currentObservation = observationSharedState.currentObservation;
      const timeZone = currentObservation?.mode === 'calendar'
        ? getObservationTimeZone(currentObservation.meta)
        : undefined;
      const actions = (result.actions as IAutoCorrectAction[]).map((action) => ({
        ...action,
        description: localizeAutoCorrectAction(action, t, d, timeZone),
      }));

      // If applyCorrections is true, apply the corrections using the corrected readings from core
      let correctedReadings: IReading[] = [];
      if (applyCorrections) {
        // The core function already returns corrected readings, but we need to:
        // 1. Create new readings that don't have IDs yet (using methods.createReading)
        // 2. Preserve existing readings with their IDs and tempIds
        
        const existingReadingsMap = new Map<number | string, IReading>();
        
        // Build a map of existing readings by id and tempId
        readings.forEach(r => {
          if (r.id) {
            existingReadingsMap.set(r.id, r);
          }
          if (r.tempId) {
            existingReadingsMap.set(r.tempId, r);
          }
        });
        
        // Process corrected readings from core
        for (const correctedReading of result.correctedReadings) {
          // Check if this reading already exists
          const existingReading = correctedReading.id 
            ? existingReadingsMap.get(correctedReading.id)
            : correctedReading.tempId 
              ? existingReadingsMap.get(correctedReading.tempId)
              : null;
          
          if (existingReading) {
            // Update existing reading with corrected dateTime
            existingReading.dateTime = correctedReading.dateTime instanceof Date 
              ? correctedReading.dateTime 
              : new Date(correctedReading.dateTime);
            correctedReadings.push(existingReading);
          } else {
            // This is a new reading, create it using methods.createReading
            const newReading = methods.createReading({
              name: localizeAutoCorrectReadingName(correctedReading.name, t),
              type: correctedReading.type,
              dateTime: correctedReading.dateTime instanceof Date 
                ? correctedReading.dateTime 
                : new Date(correctedReading.dateTime),
            });
            correctedReadings.push(newReading as IReading);
          }
        }
        
        // Apply corrections to sharedState.currentReadings
        sharedState.currentReadings = correctedReadings;
        applyChronologicalOrder();
      } else {
        // When not applying corrections, cast core IReading[] to frontend IReading[]
        correctedReadings = result.correctedReadings as IReading[];
      }

      return {
        actions,
        correctedReadings,
        invalidReadings,
      };
    },

  };

  const interval = 1000;
  const runSynchro = async (timeToWait: number) => {
    if (syncTimeoutId) {
      // A loop is already scheduled/running
      return;
    }
    syncTimeoutId = window.setTimeout(async () => {
      syncTimeoutId = null;
      const start = new Date();
      try {
        if (options.sharedStateFromObservation.currentObservation?.id && !options.sharedStateFromObservation.loading) {
          await methods.synchronizeReadings();
        }
      } catch (error) {
        console.error('Readings sync loop error:', error);
      }
      const end = new Date();
      const duration = end.getTime() - start.getTime();
      let wait = interval - duration;
      if (wait < 0) {
        wait = 300;
      }
      runSynchro(wait);
    }, timeToWait);
  }

  // ----------------------------------------------------------------------
  // Synchronisation inter-fenêtres (BroadcastChannel)
  // ----------------------------------------------------------------------
  // - Seule la fenêtre propriétaire (owner) exécute la boucle de
  //   synchronisation vers le backend, ce qui supprime les écritures
  //   concurrentes entre fenêtres (cause des conflits/pertes de relevés).
  // - Toutes les fenêtres diffusent leurs relevés à chaque changement et
  //   appliquent ceux reçus, afin que le tableau de relevés et la timeline
  //   restent synchronisés en temps réel d'une fenêtre à l'autre.
  const windowSync = useWindowSync();

  if (!hasSetupWindowSync) {
    hasSetupWindowSync = true;

    const broadcastReadings = () => {
      windowSync.broadcast('state:readings', sharedState.currentReadings);
    };

    // Diffuser nos relevés à chaque mutation locale (clic bouton, correction,
    // fusion d'ids après synchro backend, etc.). L'owner fait toujours autorité ;
    // un suiveur ne diffuse qu'une fois hydraté (cf. followerReadingsHydrated).
    watch(
      () => sharedState.currentReadings,
      () => {
        // Les minuteries de fond peuvent être suspendues. L'onglet principal
        // persiste les changements locaux et distants dès le prochain tick Vue.
        if (isWeb && windowSync.isOwner) {
          void methods.synchronizeReadings().catch(() => undefined);
        }
        if (windowSync.isApplyingRemote()) return;
        if (!windowSync.isOwner && !followerReadingsHydrated) return;
        broadcastReadings();
      },
      { deep: true }
    );

    // Appliquer les relevés reçus d'une autre fenêtre. On conserve les `id`
    // déjà connus localement (mapping tempId -> id) pour rendre l'assignation
    // d'id monotone et résister aux races de réplication.
    windowSync.on('state:readings', (payload: IReading[], message) => {
      if (isObservationMutationBlocked(message?.obsId ?? observationSharedState.currentObservation?.id)) return;
      if (!Array.isArray(payload)) return;
      // Un suiveur est désormais aligné sur l'état partagé : il peut diffuser
      // ses futures mutations locales.
      if (!windowSync.isOwner) followerReadingsHydrated = true;
      windowSync.applyRemote(() => {
        const idByTempId = new Map<string, number>();
        for (const reading of sharedState.currentReadings) {
          if (reading.tempId && reading.id) {
            idByTempId.set(reading.tempId, reading.id);
          }
        }
        sharedState.currentReadings = payload.map((raw) => {
          const reading = reconstructReadingDates(raw);
          if (!reading.id && reading.tempId && idByTempId.has(reading.tempId)) {
            reading.id = idByTempId.get(reading.tempId);
          }
          return reading;
        });
        applyChronologicalOrder(false);
      });
    });

    // L'owner fait autorité : il répond aux demandes d'hydratation des pop-out
    // avec l'état "vivant" (incluant d'éventuels relevés non encore persistés).
    windowSync.on('hydrate:request', () => {
      if (windowSync.isOwner) broadcastReadings();
    });
  }

  // Boucle de synchronisation backend : owner uniquement.
  if (!hasStartedSyncLoop && (isWeb ? !windowSync.isPopupWindow : windowSync.isOwner)) {
    hasStartedSyncLoop = true;
    runSynchro(0);
  }

  // Return both the shared state and the methods
  return {
    sharedState,
    methods,
  };
};
