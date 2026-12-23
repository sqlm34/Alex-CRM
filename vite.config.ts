import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // /pay/ is the client's payment page; it stays separate from the CRM bundle.
    rollupOptions: { input: { index: 'index.html', pay: 'pay/index.html' } },
  },
})
