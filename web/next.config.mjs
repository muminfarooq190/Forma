export default {
  devIndicators: false,
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: "/:document(quote|invoice)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination:
          (process.env.API_ORIGIN || "http://127.0.0.1:4000") + "/api/:path*",
      },
    ];
  },
};
