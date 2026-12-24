import type { McpToolDefinition } from '../../contracts/tool';
import { loadView } from '../../domain/read/chronicle-view';
import {
  EXPORT_FORMATS,
  exportDocument,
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
    'Produces a file from one chronicle, returned as text in "content" with a file name and a MIME type. "jchronic": the complete chronicle, as the application exports it, to be imported on another computer. "readings_table" and "protocol_table": delimited tables that ActoGraph can import again. "statistics_table": durations, percentages and counts for a spreadsheet. If you save it for the user, write "content" exactly as it is: never retype, reorder or shorten it. A chronicle too long to fit is refused, never cut. To read or analyse data yourself, use get_readings and get_statistics instead.',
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
  async handler(ctx, { id, format, delimiter = ';' }, deps) {
    const view = await loadView(ctx, deps, id);
    const document = exportDocument(view, format, delimiter, new Date());
    return {
      structured: {
        id: view.id,
        format,
        ...(await deps.read.deliver(ctx, document)),
        ...(format === 'jchronic' &&
          view.chronicle.hasVideo && {
            note: 'The location of the video file on the computer is not included. After import, the user must attach the video again; an export made in ActoGraph itself keeps the location.',
          }),
      },
    };
  },
};
