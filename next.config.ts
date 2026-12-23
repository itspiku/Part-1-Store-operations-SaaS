import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
];

// Cache Components is left off on purpose: every store page is private to the
// signed-in person, so nothing here should be cached between requests.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The Docker image needs a self-contained build. `next start`, which the browser tests use, can't run one.
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  serverExternalPackages: ["pg", "nodemailer"],
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  turbopack: {
    root: import.meta.dirname,
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
