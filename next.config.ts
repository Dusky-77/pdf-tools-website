import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cacheComponents conflicts with some route segment configs in Next 16 —
  // leave off so API routes (PDF→SVG) work cleanly.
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
