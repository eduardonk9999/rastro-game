import { defineConfig } from 'vite';

// Em desenvolvimento, o Vite repassa /api para a API na porta 8080. Em
// produção, quem faz esse papel é o servidor web na frente do site.
const proxy = { '/api': process.env.API_URL ?? 'http://127.0.0.1:8080' };

export default defineConfig({
  server: { proxy, fs: { allow: ['..'] } },
  preview: { proxy },
  build: { chunkSizeWarningLimit: 900 },
});
