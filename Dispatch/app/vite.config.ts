import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';

const version = readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();

export default defineConfig({
  plugins: [preact()],
  base: './',
  define: { 'import.meta.env.VITE_DISPATCH_VERSION': JSON.stringify(version) },
  build: { outDir: 'dist', target: 'safari16', sourcemap: false, assetsInlineLimit: 0 },
  test: { environment: 'node' },
} as any);
