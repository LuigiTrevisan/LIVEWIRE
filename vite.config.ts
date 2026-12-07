import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

/**
 * The shared pages (/s/...) have no app and no login, so their PDF viewer is plain pdf.js, served by the Worker from
 * these two files. They are copied into the build as they are, not bundled.
 */
const shareViewer = (): Plugin => ({
  name: 'livewire-share-viewer',
  apply: 'build',
  generateBundle() {
    if (this.environment?.name !== 'client') return;
    for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
      this.emitFile({ type: 'asset', fileName: `s-viewer/${file}`, source: readFileSync(fileURLToPath(new URL(`./node_modules/pdfjs-dist/build/${file}`, import.meta.url))) });
    }
  },
});

export default defineConfig({ plugins: [react(), cloudflare(), shareViewer()] });
