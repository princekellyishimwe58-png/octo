import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Octo is a live, client-state dashboard: every screen reads "now", so the
  // app renders on demand instead of caching prerendered HTML.
  cacheComponents: false,
  // The desktop preview panel loads the dev server from 127.0.0.1, which Next
  // treats as a different origin from localhost. Without this the page arrives
  // without its client bundle and never hydrates. Development only.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
