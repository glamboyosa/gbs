import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: 'https://www.glamboyosa.xyz',
  integrations: [tailwind(), react()],
  vite: {
    build: {
      // Inlined fonts would ship in every page's CSS instead of loading only when a page needs them.
      assetsInlineLimit: (filePath) => (filePath.endsWith('.woff2') ? false : undefined),
    },
  },
  image: { domains: ['image.api.playstation.com', 'atum-img-lp1.cdn.nintendo.net', 'assets.nintendo.com'] },
  output: 'server',
  adapter: vercel({
    webAnalytics: true,
    imageService: true,
    imagesConfig: {
      // Rotation images and book covers render at up to about 300 CSS px, so these cover 1x–3x screens.
      sizes: [320, 480, 640, 720, 960],
      formats: ['image/avif', 'image/webp'],
      // Source files are content-hashed by Astro, so a long cache is safe.
      minimumCacheTTL: 2678400,
    },
  }),
});