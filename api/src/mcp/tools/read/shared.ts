import type { McpToolAnnotations } from '../../contracts/tool';

export const READ_ONLY: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const CHRONICLE_ID = {
  type: 'string',
  maxLength: 40,
  description:
    'Chronicle id exactly as returned by list_chronicles, such as "desk-12" or "web-12".',
};

const TIME_FORMATS =
  'Local clock time of the chronicle ("2026-12-14 13:00"), an instant with its offset, or a date alone (whole day). In chronometer mode: elapsed time "HH:MM:SS".';
export const FROM = {
  type: 'string',
  maxLength: 40,
  description: `Start of the period, included. ${TIME_FORMATS}`,
};
export const TO = {
  type: 'string',
  maxLength: 40,
  description: `End of the period, included. ${TIME_FORMATS}`,
};
/** Deux périodes qui se suivent ne doivent pas compter deux fois un relevé. */
export const TO_EXCLUDED = {
  ...TO,
  description: `End of the period. Durations stop there; a reading noted exactly at this time belongs to the next period and is not counted, as in ActoGraph, except at the very end of the session. A date alone covers that whole day. ${TIME_FORMATS}`,
};
export const NAME = { type: 'string', minLength: 1, maxLength: 1000 };
