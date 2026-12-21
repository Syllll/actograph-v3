// Preserve the original Linux command and keep its destination pinned.
process.argv[5] = 'linux-x64';
await import('./publish.mjs');
