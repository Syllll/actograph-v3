import type { McpToolDefinition } from '../../contracts/tool';
import {
  EXPORT_FORMATS,
  ExportFormat,
} from '../../domain/read/export-document';
import { CHRONICLE_ID, READ_ONLY } from './shared';

interface Input {
  id: string;
  format: ExportFormat;
  delimiter?: string;
}

export const exportChronicleTool: McpToolDefinition<Input> = {
  name: 'export_chronicle',
  title: 'Export a chronicle',
  description:
    'Produces a file from one chronicle. "jchronic": the complete chronicle, as the application exports it, to be imported on another computer. "readings_table" and "protocol_table": delimited tables that ActoGraph can import again. "statistics_table": durations, percentages and counts for a spreadsheet. A small document is returned as text in "content" ("delivery": "inline"): if you save it for the user, write "content" exactly as it is, never retype, reorder or shorten it. A larger one (from a few hundred readings) is never cut: on the desktop it is saved in the "Actograph/IA" folder of the documents of the user ("delivery": "file") and you must give them its full "path"; on the website you must give them the "url" as it is ("delivery": "link", a direct download without sign-in, valid one hour for anyone who has it: do not post it anywhere else). To read or analyse data yourself, use get_readings and get_statistics instead.',
  inputSchema: {
    type: 'object',
    properties: {
      id: CHRONICLE_ID,
      format: { type: 'string', enum: [...EXPORT_FORMATS] },
      delimiter: {
        type: 'string',
        enum: [';', ',', '\t'],
        default: ';',
        description:
          'Column separator of the tables. ";" (default) opens directly in a French spreadsheet.',
      },
    },
    required: ['id', 'format'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  async handler(ctx, { id, format, delimiter = ';' }, { read }) {
    const { hasVideo, ...document } = await read.export(
      ctx,
      id,
      format,
      delimiter,
    );
    return {
      structured: {
        id,
        format,
        ...(await read.deliver(ctx, document)),
        ...(format === 'jchronic' &&
          hasVideo && {
            note: 'The location of the video file on the computer is not included. After import, the user must attach the video again; an export made in ActoGraph itself keeps the location.',
          }),
      },
    };
  },
};
