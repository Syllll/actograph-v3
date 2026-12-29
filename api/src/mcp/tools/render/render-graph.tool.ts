import { McpToolError } from '../../contracts/errors';
import type { McpToolDefinition, McpToolOutput } from '../../contracts/tool';
import type { ProducedDocument } from '../../domain/read/deliver';
import type { GraphRequest } from '../../domain/render/graph-request';
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  MAX_SIDE,
  MIN_SIDE,
  RENDER_LIMITS,
} from '../../domain/render/limits';
import { CHRONICLE_ID, FROM, READ_ONLY, TO } from '../read/shared';

const ADVICE =
  'Ask for a shorter period with "from" and "to", or for format "png". For a complete file, tell the user to export the graph from ActoGraph itself.';

const side = (axis: string, value: number) => ({
  type: 'integer',
  minimum: MIN_SIDE,
  maximum: MAX_SIDE,
  default: value,
  description: `${axis} of the drawing area in pixels, at most ${RENDER_LIMITS.web.maxSide} on the website.`,
});

export const renderGraphTool: McpToolDefinition<GraphRequest & { id: string }> =
  {
    name: 'render_graph',
    title: 'Draw the activity graph',
    description:
      'Draws the activity graph ("graphe d\'activité") of one chronicle as an image: time across, one row per observable, with the display saved in the chronicle (colours, hidden categories, height and names of friezes, time axis, annotations), as the image export of ActoGraph does. Without "from" and "to", it shows the period saved in the chronicle, if any. Also returns the period shown, the categories and the number of readings. "width" and "height" set the drawing area: margins are trimmed, the height grows when there are many rows, and the legend is added on the right. The image is for looking at: for durations and percentages use get_statistics, never measure the picture. Draw one graph at a time. To show several chronicles one under the other, make a project with edit_project instead: the user sees it in ActoGraph.',
    inputSchema: {
      type: 'object',
      properties: {
        id: CHRONICLE_ID,
        from: FROM,
        to: TO,
        width: side('Width', DEFAULT_WIDTH),
        height: side('Height', DEFAULT_HEIGHT),
        legend: {
          type: 'boolean',
          default: true,
          description: 'Add the legend ("légende") with names and colours.',
        },
        format: {
          type: 'string',
          enum: ['png', 'svg', 'both'],
          default: 'png',
          description:
            '"png": an image. "svg": vector text in "svg.content" when it is short, otherwise a file for the user, as with "deliver". "both": the two.',
        },
        deliver: {
          type: 'string',
          enum: ['inline', 'file'],
          default: 'inline',
          description:
            '"file": when the user wants to keep the image. Also saves it for them: on the desktop as a file whose full "path" you must give them, on the website as a "url" to give them as it is (valid one hour).',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    kind: 'read',
    async handler(ctx, { id, ...request }, deps): Promise<McpToolOutput> {
      const { format = 'png', deliver = 'inline' } = request;
      const { name, description, svg, png } = await deps.render.render(
        ctx,
        id,
        request,
      );
      const now = new Date();
      const file = (
        extension: string,
        mime: string,
        content: ProducedDocument['content'],
      ) =>
        deps.read
          .deliver(
            ctx,
            {
              title: name,
              suffix: 'graph',
              extension,
              now,
              mime,
              content,
              advice: ADVICE,
            },
            { asFile: deliver === 'file' },
          )
          .catch((error) => {
            // L'image suffit : l'absence du fichier est expliquée à côté.
            if (png && error instanceof McpToolError) {
              return { delivery: 'none', reason: error.message };
            }
            throw error;
          });
      const documents = {
        ...(format !== 'png' && {
          svg: await file('svg', 'image/svg+xml', svg),
        }),
        ...(png &&
          deliver === 'file' && { png: await file('png', 'image/png', png) }),
      };
      return {
        structured: { ...description, ...documents },
        ...(png && {
          images: [
            {
              data: Buffer.from(png).toString('base64'),
              mimeType: 'image/png',
            },
          ],
        }),
      };
    },
  };
