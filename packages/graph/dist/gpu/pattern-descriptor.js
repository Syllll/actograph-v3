// Weak keys follow the lifetime of the committed scene, including buffer swaps.
const descriptors = new WeakMap();
export function registerPatternDescriptor(sprite, descriptor) {
    descriptors.set(sprite, descriptor);
}
export function getPatternDescriptor(sprite) {
    return descriptors.get(sprite);
}
//# sourceMappingURL=pattern-descriptor.js.map