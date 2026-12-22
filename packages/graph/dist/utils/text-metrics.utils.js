let measureCanvas = null;
/** Text metrics shared by axis layout and descriptors, in screen pixels. */
export function measureAxisTextWidth(text, fontSize, fontFamily, fontStyle) {
    if (typeof document === 'undefined')
        return text.length * fontSize * 0.6;
    measureCanvas ?? (measureCanvas = document.createElement('canvas'));
    const context = measureCanvas.getContext('2d');
    if (!context)
        return text.length * fontSize * 0.6;
    context.font = `${fontStyle ? `${fontStyle} ` : ''}${fontSize}px ${fontFamily}`;
    return context.measureText(text).width;
}
//# sourceMappingURL=text-metrics.utils.js.map