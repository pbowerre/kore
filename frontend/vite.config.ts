import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const bypassHtml = (req: any) => {
  if (req.headers && req.headers.accept && req.headers.accept.includes('text/html')) {
    return '/index.html';
  }
};
// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/waitlist': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/agents': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/markets': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/auth': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/users': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/admin/users': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/system': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
      '/portfolio': {
        target: 'http://localhost:3500',
        changeOrigin: true,
        secure: false,
        bypass: bypassHtml,
      },
    },
  },
})
