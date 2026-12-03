import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // L'application est entièrement dynamique (données par requête) :
  // on n'utilise pas le modèle Cache Components pour garder le code simple.
  cacheComponents: false,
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
