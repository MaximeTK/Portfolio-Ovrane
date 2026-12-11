import type { NextConfig } from "next";

// CSP de l'API et des fichiers ; celle des pages, à nonce, vient du middleware
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  experimental: {
    // Tout chemin inconnu est rendu : sur disque, un anonyme remplirait le VPS
    isrFlushToDisk: false,
    // Corps gardé par le middleware, relais d'Illusion exclu : 100 Ko au plus
    middlewareClientMaxBodySize: "100kb",
  },
  // Le logiciel Ovrane reçoit Illusion seul ; API, fichiers et _next passent
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/:chemin((?!api/|_|logiciel)[^.]*)",
          has: [{ type: "header", key: "user-agent", value: ".*Ovrane-Logiciel/.*" }],
          destination: "/logiciel",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    const communs = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    // Le relais garde la CSP d'Illusion : celle du site la remplacerait
    const sansPages = ["/api/:path((?!illusion/app/).*)", "/_next/:path*", "/assets/:path*", "/favicon.ico"];
    return [
      ...sansPages.map((source) => ({ source, headers: [{ key: "Content-Security-Policy", value: csp }] })),
      { source: "/:path*", headers: communs },
    ];
  },
};

export default nextConfig;
