import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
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
