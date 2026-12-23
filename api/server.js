import { createApp } from './app.js';
import { log, memoryStore, postgresStore } from './store.js';

const port = Number(process.env.PORT ?? 8080);
const store = process.env.DATABASE_URL ? postgresStore(process.env.DATABASE_URL) : memoryStore();
if (store.kind === 'memory') log('warn', 'sem DATABASE_URL: o ranking some quando a API reiniciar');

const server = createApp(store);
server.listen(port, () => log('info', 'API no ar', { port, store: store.kind }));

// Docker e Kubernetes avisam com SIGTERM antes de matar o processo: termina as
// requisições em andamento e sai.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(async () => {
      await store.close();
      log('info', 'API encerrada');
      process.exit(0);
    });
  });
}
