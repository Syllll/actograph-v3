import { CanvasTextMetrics, Color, Graphics, Text, TilingSprite, graphicsContextToSvg } from 'pixi.js';
import { BackgroundPatternEnum } from '@actograph/core';
import { getPatternDescriptor } from '../gpu/pattern-descriptor';
import { PATTERN_SIZE } from '../gpu/pattern-canvas';
import { createSvgDocument, escapeXml, svgBody, svgNumber } from '../utils/svg-document';
function exportText(text) {
    if (!text.text)
        return '';
    const style = text.style;
    const metrics = CanvasTextMetrics.measureText(text.text, style);
    const bounds = text.getLocalBounds();
    const color = Color.shared.setValue(style.fill).toHex();
    const font = Array.isArray(style.fontFamily) ? style.fontFamily.join(', ') : (style.fontFamily ?? 'Arial');
    const baseline = metrics.fontProperties.ascent
        + Math.max(0, (metrics.lineHeight - metrics.fontProperties.fontSize) / 2);
    const lines = metrics.lines.map((line, i) => {
        const align = style.align === 'right' ? 1 : style.align === 'center' ? 0.5 : 0;
        const x = bounds.minX + (metrics.maxLineWidth - metrics.lineWidths[i]) * align;
        const y = bounds.minY + baseline + i * (metrics.lineHeight + style.leading);
        const length = metrics.lineWidths[i] > 0
            ? ` textLength="${svgNumber(metrics.lineWidths[i])}" lengthAdjust="spacingAndGlyphs"` : '';
        return `<tspan x="${svgNumber(x)}" y="${svgNumber(y)}"${length}>${escapeXml(line)}</tspan>`;
    }).join('');
    return `<text xml:space="preserve" font-family="${escapeXml(font)}" font-size="${svgNumber(style.fontSize)}" font-weight="${escapeXml(String(style.fontWeight ?? 'normal'))}" font-style="${escapeXml(style.fontStyle ?? 'normal')}" letter-spacing="${svgNumber(style.letterSpacing)}" fill="${color}">${lines}</text>`;
}
function exportPattern(sprite, id) {
    const descriptor = getPatternDescriptor(sprite);
    if (!descriptor)
        throw new Error('SVG export: unregistered pattern');
    const parsedColor = Color.shared.setValue(descriptor.color);
    const color = parsedColor.toHex();
    const opacity = svgNumber(parsedColor.alpha);
    const horizontal = '<path d="M0 4H16M0 12H16"/>';
    const vertical = '<path d="M4 0V16M12 0V16"/>';
    let tile;
    switch (descriptor.pattern) {
        case BackgroundPatternEnum.Horizontal:
            tile = horizontal;
            break;
        case BackgroundPatternEnum.Vertical:
            tile = vertical;
            break;
        case BackgroundPatternEnum.Diagonal:
            tile = '<path d="M0 8L8 0M0 16L16 0M8 16L16 8"/>';
            break;
        case BackgroundPatternEnum.Grid:
            tile = horizontal + vertical;
            break;
        case BackgroundPatternEnum.Dots:
            tile = '<circle cx="4" cy="4" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="12" cy="4" r="1"/><circle cx="12" cy="12" r="1"/>';
            break;
        default: throw new Error('SVG export: unsupported pattern');
    }
    const dots = descriptor.pattern === BackgroundPatternEnum.Dots;
    const { a, b, c, d, tx, ty } = sprite.tileTransform.matrix;
    const transform = [a, b, c, d, tx, ty].map(svgNumber).join(' ');
    const x = -sprite.anchor.x * sprite.width;
    const y = -sprite.anchor.y * sprite.height;
    return `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${PATTERN_SIZE}" height="${PATTERN_SIZE}" patternTransform="matrix(${transform})">`
        + `<g fill="${dots ? color : 'none'}" stroke="${dots ? 'none' : color}" fill-opacity="${opacity}" stroke-opacity="${opacity}" stroke-width="1">${tile}</g></pattern></defs>`
        + `<rect x="${svgNumber(x)}" y="${svgNumber(y)}" width="${svgNumber(sprite.width)}" height="${svgNumber(sprite.height)}" fill="url(#${id})"/>`;
}
/** Axis-aligned bounds of a mask Graphics, in its parent's coordinates. */
function exportClipRect(mask) {
    mask.updateLocalTransform();
    const { a, b, c, d, tx, ty } = mask.localTransform;
    if (b !== 0 || c !== 0)
        throw new Error('SVG export: unsupported rotated mask');
    const local = mask.context.bounds;
    const x1 = a * local.minX + tx;
    const x2 = a * local.maxX + tx;
    const y1 = d * local.minY + ty;
    const y2 = d * local.maxY + ty;
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    return `<rect x="${svgNumber(x)}" y="${svgNumber(y)}" width="${svgNumber(Math.abs(x2 - x1))}" height="${svgNumber(Math.abs(y2 - y1))}"/>`;
}
/** Serializes only the committed, visible scene. No bitmap fallback. */
export function exportSvgScene(stage, width, height, excluded = new Set(), origin = { x: 0, y: 0 }) {
    let nextId = 0;
    const visit = (node) => {
        if (excluded.has(node) || !node.visible || !node.renderable || node.alpha <= 0)
            return '';
        // Only a rectangular Graphics mask owned by the node (time-range clip) is
        // supported, exported as an SVG clipPath.
        const mask = node.mask instanceof Graphics && node.mask.parent === node ? node.mask : null;
        const unsupportedEffects = (node.effects ?? []).filter((effect) => !mask || effect.mask !== mask);
        if (unsupportedEffects.length)
            throw new Error('SVG export: unsupported scene effect');
        node.updateLocalTransform();
        const { a, b, c, d, tx, ty } = node.localTransform;
        const matrix = [a, b, c, d, tx, ty].map(svgNumber).join(' ');
        let body = '';
        if (node instanceof Graphics && node.context.instructions.length) {
            if (node.context.instructions.some((instruction) => instruction.action === 'texture')) {
                throw new Error('SVG export: unsupported graphics texture');
            }
            body = svgBody(graphicsContextToSvg(node, 5), `shape-${nextId++}`);
        }
        else if (node instanceof Text) {
            body = exportText(node);
        }
        else if (node instanceof TilingSprite) {
            body = exportPattern(node, `pattern-${nextId++}`);
        }
        else if ('renderPipeId' in node && node.renderPipeId !== 'graphics') {
            throw new Error(`SVG export: unsupported object ${node.renderPipeId}`);
        }
        const children = node.children.filter((child) => child !== mask).map(visit).join('');
        if (mask) {
            const clip = exportClipRect(mask);
            const id = `clip-${nextId++}`;
            body = `<defs><clipPath id="${id}">${clip}</clipPath></defs><g clip-path="url(#${id})">${body}${children}</g>`;
        }
        else {
            body += children;
        }
        return body ? `<g transform="matrix(${matrix})" opacity="${svgNumber(node.alpha)}">${body}</g>` : '';
    };
    const body = visit(stage);
    return createSvgDocument(width, height, `<g transform="translate(${svgNumber(-origin.x)} ${svgNumber(-origin.y)})">${body}</g>`);
}
//# sourceMappingURL=svg-scene-exporter.js.map