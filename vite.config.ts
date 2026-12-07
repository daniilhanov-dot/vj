import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Один статический билд для всех студий; адрес студии — /s/<slug>/.
export default defineConfig({
  plugins: [react()],
  server: { host: true },
});
