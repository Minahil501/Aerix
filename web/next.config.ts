import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    const moved = [
      ["/", "/today"],
      ["/admin", "/admin/system"],
      ["/system", "/admin/system"],
      ["/insights", "/admin/models"],
      ["/analytics", "/patterns"],
      ["/drift", "/admin/agents/drift"],
      ["/admin/drift", "/admin/agents/drift"],
      ["/pipeline", "/admin/pipeline"],
      ["/agents", "/admin/agents"],
      ["/data", "/admin/data"],
    ];
    return moved.map(([source, destination]) => ({ source, destination, permanent: false }));
  },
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
