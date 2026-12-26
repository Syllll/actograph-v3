/**
 * @actograph/core
 * 
 * Core business logic shared between backend and mobile.
 * This package contains pure TypeScript logic without framework dependencies.
 * 
 * @packageDocumentation
 */

// Export enums
export * from './enums/index';

// Export types
export * from './types/index';

// Export statistics
export * from './statistics/index';

// Export import (parsers and converters)
export * from './import/index';

// Export validation
export * from './validation/index';

// Export chronicle types (registry, resolution, creation, conversion)
export * from './chronicle-types/index';

// Export utils
export * from './utils/index';

// Export convertMobileObservation explicitly for better tree-shaking and Vite compatibility
export { convertMobileObservation } from './utils/mobile-compat';


// Shared CSV and spreadsheet exchange contracts.
export * from "./exchange/index";

// Annotations du graphe, ajustement des relevés sur le graphe, relevés d'origine.
export * from './annotations/index';
export * from './graph-adjust/index';
export * from './original-readings/index';

// Historique des versions (changelog) : format, validation, sélection.
export * from './changelog/index';
export * from './projects/index';
