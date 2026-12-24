import { McpToolError } from '../../contracts/errors';
import type { McpToolDefinition, McpToolOutput } from '../../contracts/tool';
import { loadView } from '../../domain/read/chronicle-view';
import type { GraphRequest } from '../../domain/render/graph-request';
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  MAX_SIDE,
  MIN_SIDE,
  RENDER_LIMITS,
} from '../../domain/render/limits';
import { CHRONICLE_ID, FROM, READ_ONLY, TO } from '../read/shared';

const SVG_ADVICE =
  'Ask for a shorter period with "from" and "to", or for format "png". For a complete SVG file, tell the user to export the graph from ActoGraph itself.';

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
      'Draws the activity graph ("graphe d\'activité") of one chronicle as an image: time across, one row per observable, with the colours, hidden categories, zoom and annotations saved by the user, as the image export of ActoGraph does. Also returns the period shown, the categories and the number of readings. "width" and "height" set the drawing area: margins are trimmed, the height grows when there are many rows, and the legend is added on the right. The image is for looking at: for durations and percentages use get_statistics, never measure the picture. Draw one graph at a time.',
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
            '"png": an image. "svg": vector text in "svg.content", only for short periods or small chronicles. "both": the two.',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    kind: 'read',
    async handler(ctx, { id, ...request }, deps): Promise<McpToolOutput> {
      const { format = 'png' } = request;
      const view = await loadView(ctx, deps, id);
      const { description, svg, png } = await deps.render.render(
        ctx,
        view,
        request,
      );
      const document =
        format === 'png'
          ? undefined
          : await deps.read
              .deliver(ctx, {
                name: `${view.id}-graph.svg`,
                mime: 'image/svg+xml',
                text: svg,
                advice: SVG_ADVICE,
              })
              .catch((error) => {
                // L'image suffit : l'absence du SVG est expliquée à côté.
                if (png && error instanceof McpToolError) {
                  return { delivery: 'none', reason: error.message };
                }
                throw error;
              });
      return {
        structured: { ...description, ...(document && { svg: document }) },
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
