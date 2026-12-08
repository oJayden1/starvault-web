import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isSingleFile = process.env.SINGLE_FILE === '1';

const PUBLIC_ASSETS_TO_INLINE: ReadonlyArray<{ relPath: string; mime: string }> = [
  { relPath: 'fonts/space_grotesk.ttf', mime: 'font/ttf' },
  { relPath: 'fonts/plus_jakarta_sans.ttf', mime: 'font/ttf' },
  { relPath: 'fonts/jetbrains_mono.ttf', mime: 'font/ttf' },
  { relPath: 'images/ic_launcher.png', mime: 'image/png' },
  { relPath: 'images/img_empty_vault.jpg', mime: 'image/jpeg' },
];

function inlinePublicAssetsPlugin(): Plugin {
  let outDir = 'dist';
  let publicDir = 'public';

  return {
    name: 'starvault-inline-public-assets',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      publicDir = config.publicDir;
    },
    closeBundle() {
      const htmlPath = resolve(outDir, 'index.html');
      if (!existsSync(htmlPath)) return;

      let html = readFileSync(htmlPath, 'utf8');
      for (const { relPath, mime } of PUBLIC_ASSETS_TO_INLINE) {
        const assetPath = resolve(publicDir, relPath);
        if (!existsSync(assetPath)) continue;
        const base64 = readFileSync(assetPath).toString('base64');
        const dataUri = `data:${mime};base64,${base64}`;
        // Replace ./path before /path so no stray leading dot remains
        html = html.replaceAll(`./${relPath}`, dataUri).replaceAll(`/${relPath}`, dataUri);
      }

      writeFileSync(htmlPath, html, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    ...(isSingleFile ? [viteSingleFile(), inlinePublicAssetsPlugin()] : []),
  ],
  build: {
    target: 'es2022',
    sourcemap: !isSingleFile,
  },
  test: {
    environment: 'node',
    include: ['src/test/**/*.test.ts', 'src/test/**/*.test.tsx'],
  },
});
