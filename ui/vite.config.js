export default {
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['unkernel'] },
  build: { rollupOptions: { input: ['index.html', 'site/index.html'] } },
}
