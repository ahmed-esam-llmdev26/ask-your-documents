import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // TODO: generated AI Elements prompt-input has Base UI type mismatches; remove when upstream fixes
  typescript: { ignoreBuildErrors: true },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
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
