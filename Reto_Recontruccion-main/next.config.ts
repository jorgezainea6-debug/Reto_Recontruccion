import type { NextConfig } from "next";

// Puerto local de la API FastAPI (uvicorn). En Vercel la API es la función api/index.py.
const API_LOCAL = process.env.API_LOCAL_URL ?? "http://127.0.0.1:8001";

const nextConfig: NextConfig = {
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
  // /api/py/* -> FastAPI. En desarrollo va a uvicorn; en Vercel, a la función Python.
  rewrites: async () => [
    {
      source: "/api/py/:path*",
      destination:
        process.env.NODE_ENV === "development" ? `${API_LOCAL}/api/py/:path*` : "/api/",
    },
  ],
};

export default nextConfig;
