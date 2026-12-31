// Exit if the gateway disappears, including on Windows where signals may terminate it immediately.
process.once('disconnect', () => process.exit(0));
await import('../../server.mjs');
