import { defineConfig } from 'vite';

export default defineConfig({
  define: {
    // 告诉 Cesium 去哪里找 Workers / Assets（静态资源由 copy-cesium.mjs 放到 public/cesium）
    CESIUM_BASE_URL: JSON.stringify('/cesium/'),
  },
  server: { port: 5180, open: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
