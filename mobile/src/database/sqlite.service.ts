import { Capacitor } from '@capacitor/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
  SQLiteDBConnection,
} from '@capacitor-community/sqlite';

const DB_NAME = 'actograph_mobile';

class SQLiteService {
  private sqlite: SQLiteConnection;
  private db: SQLiteDBConnection | null = null;
  private initialized = false;
  private platform: string;

  constructor() {
    this.sqlite = new SQLiteConnection(CapacitorSQLite);
    this.platform = Capacitor.getPlatform();
  }

  /**
   * Initialize the SQLite database
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    try {
      // Check if running on web
      if (this.platform === 'web') {
        // For web, we need to use the jeep-sqlite web component
        const jeepSqliteEl = document.querySelector('jeep-sqlite');
        if (jeepSqliteEl) {
          await customElements.whenDefined('jeep-sqlite');
          await this.sqlite.initWebStore();
        }
      }

      // Create or open the database
      const ret = await this.sqlite.checkConnectionsConsistency();
      const isConnection = (await this.sqlite.isConnection(DB_NAME, false)).result;

      if (ret.result && isConnection) {
        this.db = await this.sqlite.retrieveConnection(DB_NAME, false);
      } else {
        this.db = await this.sqlite.createConnection(
          DB_NAME,
          false,
          'no-encryption',
          1,
          false
        );
      }

      await this.db.open();
      await this.db.execute('PRAGMA foreign_keys = ON');

      // Run migrations
      await this.runMigrations();

      this.initialized = true;
      console.log('SQLite database initialized successfully');
    } catch (error) {
      console.error('Failed to initialize SQLite database:', error);
      throw error;
    }
  }

  /**
   * Get the database connection
   */
  getConnection(): SQLiteDBConnection {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db;
  }

  /**
   * Run database migrations
   */
  private async runMigrations(): Promise<void> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    // Check current version
    const versionResult = await this.db.query('PRAGMA user_version');
    const currentVersion = versionResult.values?.[0]?.user_version ?? 0;

    // Migration 1: Initial schema
    if (currentVersion < 1) {
      await this.migration_001_initial_schema();
      await this.db.execute('PRAGMA user_version = 1');
    }

    // Migration 2: Add meta column to protocol_items
    if (currentVersion < 2) {
      await this.migration_002_add_meta_field();
      await this.db.execute('PRAGMA user_version = 2');
    }

    // Migration 3: Add meta column to observations (uiScale, ...)
    if (currentVersion < 3) {
      await this.migration_003_add_observation_meta();
      await this.db.execute('PRAGMA user_version = 3');
    }

    // Migration 4: Columns kept for the desktop, and the chronometer origin
    if (currentVersion < 4) {
      await this.migration_004_add_desktop_round_trip_columns();
      await this.db.execute('PRAGMA user_version = 4');
    }

    console.log('Database migrations completed. Current version: 4');
  }

  /**
   * Capacitor SQLite returns PRAGMA table_info rows as objects ({ name })
   * or, on some platforms, as positional arrays (cid, name, type, ...).
   */
  private async hasColumn(tableName: string, columnName: string): Promise<boolean> {
    if (!this.db) {
      return false;
    }

    const tableInfo = await this.db.query(`PRAGMA table_info(${tableName})`);
    return (tableInfo.values ?? []).some((row: unknown) => {
      if (Array.isArray(row)) {
        return row[1] === columnName;
      }
      if (row && typeof row === 'object') {
        const name = (row as { name?: unknown }).name;
        return name === columnName;
      }
      return false;
    });
  }

  /**
   * Migration 001: Initial schema
   */
  private async migration_001_initial_schema(): Promise<void> {
    if (!this.db) return;

    const schema = `
      -- Observations table
      CREATE TABLE IF NOT EXISTS observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        type TEXT DEFAULT 'Normal',
        mode TEXT DEFAULT 'Chronometer',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        deleted_at TEXT
      );

      -- Protocols table
      CREATE TABLE IF NOT EXISTS protocols (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        observation_id INTEGER NOT NULL UNIQUE,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (observation_id) REFERENCES observations(id) ON DELETE CASCADE
      );

      -- Protocol items table (categories and observables)
      CREATE TABLE IF NOT EXISTS protocol_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        protocol_id INTEGER NOT NULL,
        parent_id INTEGER,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('category', 'observable')),
        color TEXT,
        action TEXT,
        display_mode TEXT,
        background_pattern TEXT,
        sort_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (protocol_id) REFERENCES protocols(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_id) REFERENCES protocol_items(id) ON DELETE CASCADE
      );

      -- Readings table
      CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        observation_id INTEGER NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('START', 'STOP', 'PAUSE_START', 'PAUSE_END', 'DATA')),
        name TEXT,
        description TEXT,
        date TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (observation_id) REFERENCES observations(id) ON DELETE CASCADE
      );

      -- Indexes
      CREATE INDEX IF NOT EXISTS idx_observations_name ON observations(name);
      CREATE INDEX IF NOT EXISTS idx_observations_created_at ON observations(created_at);
      CREATE INDEX IF NOT EXISTS idx_protocol_items_protocol_id ON protocol_items(protocol_id);
      CREATE INDEX IF NOT EXISTS idx_protocol_items_parent_id ON protocol_items(parent_id);
      CREATE INDEX IF NOT EXISTS idx_readings_observation_id ON readings(observation_id);
      CREATE INDEX IF NOT EXISTS idx_readings_date ON readings(date);
    `;

    await this.db.execute(schema);
    console.log('Migration 001: Initial schema created');
  }

  /**
   * Migration 002: Add meta column to protocol_items
   * 
   * La colonne meta stocke un JSON avec des métadonnées diverses,
   * notamment la position des catégories : { position: { x: number, y: number } }
   */
  private async migration_002_add_meta_field(): Promise<void> {
    if (!this.db) return;

    try {
      if (!(await this.hasColumn('protocol_items', 'meta'))) {
        await this.db.execute('ALTER TABLE protocol_items ADD COLUMN meta TEXT');
        console.log('Migration 002: Added meta column to protocol_items');
      } else {
        console.log('Migration 002: meta column already exists, skipping');
      }
    } catch (error) {
      console.error('Migration 002 failed:', error);
      throw error;
    }
  }

  /**
   * Migration 003: Add meta column to observations
   *
   * Stocke un JSON libre avec les métadonnées de disposition de la chronic
   * (ex: uiScale pour la taille globale des boutons). Nullable : les
   * observations existantes restent valides (meta = NULL => traité comme
   * "pas de meta" côté code, compatibilité ascendante).
   */
  private async migration_003_add_observation_meta(): Promise<void> {
    if (!this.db) return;

    try {
      if (!(await this.hasColumn('observations', 'meta'))) {
        await this.db.execute('ALTER TABLE observations ADD COLUMN meta TEXT');
        console.log('Migration 003: Added meta column to observations');
      } else {
        console.log('Migration 003: meta column already exists, skipping');
      }
    } catch (error) {
      console.error('Migration 003 failed:', error);
      throw error;
    }
  }

  /**
   * Migration 004: colonnes ajoutées, toutes facultatives.
   *
   * - `observations.video_path`, `protocols.name`, `protocols.description` et
   *   `protocol_items.description` : le téléphone ne s'en sert pas ou peu, mais
   *   les rend au bureau tels quels.
   * - `observations.chronometer_origin` : instant réel (ISO) du zéro du
   *   chronomètre pendant un enregistrement. Propre à l'appareil, jamais exporté.
   *
   * Jusqu'en mai 2026, l'import écrivait « Chronometer » quel que soit le
   * fichier, sans `meta`. Une telle chronique encore vide redevient en dates,
   * ce que le téléphone y aurait enregistré jusqu'ici.
   */
  private async migration_004_add_desktop_round_trip_columns(): Promise<void> {
    if (!this.db) return;

    const columns: [table: string, column: string][] = [
      ['observations', 'video_path'],
      ['observations', 'chronometer_origin'],
      ['protocols', 'name'],
      ['protocols', 'description'],
      ['protocol_items', 'description'],
    ];

    try {
      for (const [table, column] of columns) {
        if (!(await this.hasColumn(table, column))) {
          await this.db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
        }
      }
      await this.db.execute(`
        UPDATE observations SET mode = 'Calendar'
        WHERE mode = 'Chronometer' AND meta IS NULL
          AND NOT EXISTS (SELECT 1 FROM readings WHERE readings.observation_id = observations.id)
      `);
      console.log('Migration 004: Added desktop round-trip columns');
    } catch (error) {
      console.error('Migration 004 failed:', error);
      throw error;
    }
  }

  /**
   * Close the database connection
   */
  async close(): Promise<void> {
    if (this.db) {
      await this.db.close();
      await this.sqlite.closeConnection(DB_NAME, false);
      this.db = null;
      this.initialized = false;
    }
  }

  /**
   * Execute a query and return results
   */
  async query<T = unknown>(sql: string, values?: unknown[]): Promise<T[]> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const result = await this.db.query(sql, values);
    return (result.values ?? []) as T[];
  }

  /**
   * Execute a statement (INSERT, UPDATE, DELETE)
   */
  async run(sql: string, values?: unknown[]): Promise<{ changes: number; lastId: number }> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const result = await this.db.run(sql, values);
    return {
      changes: result.changes?.changes ?? 0,
      lastId: result.changes?.lastId ?? 0,
    };
  }

  /**
   * Execute multiple statements in a transaction
   */
  async executeTransaction(statements: { statement: string; values?: unknown[] }[]): Promise<void> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    await this.db.executeSet(statements);
  }

  /**
   * Clear all data from all tables
   */
  async clearAllData(): Promise<void> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    await this.executeTransaction([
      { statement: 'DELETE FROM readings' },
      { statement: 'DELETE FROM protocol_items' },
      { statement: 'DELETE FROM protocols' },
      { statement: 'DELETE FROM observations' },
    ]);

    console.log('All data cleared from database');
  }
}

// Singleton instance
export const sqliteService = new SQLiteService();

