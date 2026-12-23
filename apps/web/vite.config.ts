import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The Rust server from `server/`. For the browser it is the same site.
  server: { proxy: { '/api': 'http://127.0.0.1:4180' } },
});
