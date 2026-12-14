import { defineConfig, type Options } from 'tsup';

const common: Options = {
  format: ['esm'],
  dts: true,
  sourcemap: true,
  target: 'es2022',
  outDir: 'dist',
  tsconfig: 'tsconfig.lib.json',
  external: ['react', 'react-dom', /^@contentful\//],
};

// Nx cleans dist before running both builds. Keep each runtime file's
// 'use client' directive, and bundle shared sources only into the build tools.
export default defineConfig([
  {
    ...common,
    entry: [
      'src/**/*.ts',
      'src/**/*.tsx',
      '!src/**/*.test.ts',
      '!src/**/*.test.tsx',
      '!src/next.ts',
      '!src/next/**',
      '!src/instrumentation/compiler/**',
    ],
    bundle: false,
  },
  {
    ...common,
    entry: {
      next: 'src/next.ts',
      'next/instrumentation-loader': 'src/next/instrumentation-loader.ts',
    },
    bundle: true,
    splitting: false,
  },
]);
