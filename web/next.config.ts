import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["playwright", "playwright-core", "pdfjs-dist"],
};
export default config;
