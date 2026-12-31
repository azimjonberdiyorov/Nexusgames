import { readEnv } from './env';
import { startServer } from './server';

const server = await startServer(readEnv());
console.log(`NEXUS GAMES server on port ${server.port}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close().then(() => process.exit(0)));
}
