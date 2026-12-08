import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'copy-soundtouch-processor',
      generateBundle() {
        const processor = readFileSync(
          new URL('./node_modules/@soundtouchjs/audio-worklet/.dist/soundtouch-processor.js', import.meta.url),
        )
        this.emitFile({
          type: 'asset',
          fileName: 'soundtouch-processor.js',
          source: processor,
        })
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        entryFileNames: (chunk) => `${chunk.name}.js`,
      },
      input: {
        popup: 'index.html',
        background: 'src/background/index.ts',
        content: 'src/content/youtube.ts',
        offscreen: 'src/offscreen/index.html',
      },
    },
  },
})
