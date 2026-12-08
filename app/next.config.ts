import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Types are checked by `next build` and by `npm run typecheck` in CI.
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
