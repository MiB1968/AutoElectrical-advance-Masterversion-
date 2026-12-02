import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({command}) => {
  const isBuild = command === 'build';
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isBuild
        ? [
            VitePWA({
              strategies: 'injectManifest',
              srcDir: 'src',
              filename: 'sw.js',
              registerType: 'prompt',
              injectRegister: null,
              injectManifest: {
                rollupFormat: 'iife',
                globPatterns: ['**/*.{js,css,html,ico,png,webp,svg,webmanifest}'],
                globIgnores: ['**/webLlmWorker-*.js'],
              },
              includeAssets: [
                'favicon.ico',
                'favicon-32x32.png',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-192x192.png',
                'pwa-maskable-512x512.png',
                'offline.html',
                'assets/images/ramti_remastered_crest.webp',
                'assets/images/ramti_remastered_hero_banner.jpg',
                'assets/images/ramti_remastered_workshop_banner.webp',
              ],
              manifest: {
                id: '/',
                name: 'RAMTi Electrical Lab Pro — Remastered Executive Edition',
                short_name: 'RAMTi Lab Pro',
                description:
                  'Automotive Electronics Diagnostics, ECU Bench Testing and AI Repair Assistance.',
                start_url: '/',
                scope: '/',
                display: 'standalone',
                theme_color: '#05070D',
                background_color: '#05070D',
                orientation: 'any',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-maskable-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      holdUntilCrawlEnd: false,
      include: [
        'three',
        'three/addons/controls/OrbitControls.js',
        'three/addons/environments/RoomEnvironment.js',
        'd3',
        'recharts',
        'react-is',
      ],
      exclude: ['html2canvas', 'canvg', 'dompurify'],
    },
    build: {
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/@mlc-ai/web-llm')) {
              return 'vendor-webllm';
            }
            if (id.includes('node_modules/@google/genai')) {
              return 'vendor-genai';
            }
            if (id.includes('node_modules/minisearch') || id.includes('node_modules/jszip')) {
              return 'vendor-utils';
            }
            if (id.includes('node_modules/three')) {
              return 'vendor-three';
            }
            if (
              id.includes('node_modules/recharts') ||
              id.includes('node_modules/d3') ||
              id.includes('node_modules/react-is')
            ) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/jspdf') || id.includes('node_modules/html2canvas')) {
              return 'vendor-pdf';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('phTroubleScenarios') && id.endsWith('.json')) {
              return 'data-ph-scenarios';
            }
            if (id.includes('saej1979') && id.endsWith('.json')) {
              return 'data-obdb';
            }
            if (id.includes('ecuPinoutData')) {
              return 'data-ecu-pinouts';
            }
            if (id.includes('oemKnowledgeDatabase')) {
              return 'data-oem-knowledge';
            }
            if (
              id.includes('src/data/fuseboxinfo/') ||
              id.includes('src/data/startmycar/') ||
              id.includes('unifiedOemCompiledKnowledge.json')
            ) {
              return 'data-oem-fusebox';
            }
            if (id.includes('oemOscilloscopeWaveformsCatalog')) {
              return 'data-oem-oscilloscope';
            }
            if (id.includes('archiveOrgToyotaCatalog')) {
              return 'data-oem-toyota';
            }
            if (id.includes('ecuPcbComponentsCatalog')) {
              return 'data-oem-pcb';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
