import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

async function runBuild() {
  console.log('[build] 1/3 Building Side Panel & copying public assets...');
  await build({
    root: rootDir,
    base: './',
    publicDir: resolve(rootDir, 'public'),
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve(rootDir, 'dist'),
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          sidepanel: resolve(rootDir, 'sidepanel.html'),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    logLevel: 'info',
  });

  console.log('[build] 2/3 Building Background Service Worker (ES)...');
  await build({
    root: rootDir,
    configFile: false,
    publicDir: false,
    build: {
      outDir: resolve(rootDir, 'dist'),
      emptyOutDir: false,
      copyPublicDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'info',
  });

  console.log('[build] 3/3 Building Content Script (IIFE)...');
  await build({
    root: rootDir,
    configFile: false,
    publicDir: false,
    build: {
      outDir: resolve(rootDir, 'dist'),
      emptyOutDir: false,
      copyPublicDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, 'src/content/index.ts'),
        name: 'SiteRayContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'info',
  });

  console.log('[build] Done. Extension ready in dist/');
}

runBuild().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
