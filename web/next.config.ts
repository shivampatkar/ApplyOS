import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["playwright", "playwright-core", "pdfjs-dist", "tesseract.js", "@tesseract.js-data/eng"],
};
export default config;
