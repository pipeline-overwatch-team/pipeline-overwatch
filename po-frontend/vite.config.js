import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '^/api(?:/|$)': {
        target: 'http://127.0.0.1:8000',
        rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ''),
      },
      '^/satellite-tiles/s2cloudless(?:-20(?:1[89]|2[0-5]))?_3857/default/g/(?:[0-9]|1[0-4])/[0-9]{1,5}/[0-9]{1,5}\\.jpg$': {
        target: 'https://tiles.maps.eox.at',
        changeOrigin: true,
        rewrite: (path) => path.replace('/satellite-tiles/', '/wmts/1.0.0/'),
        proxyTimeout: 15000,
      },
    },
  },
});
