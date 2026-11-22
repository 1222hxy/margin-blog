/** @type {import('next').NextConfig} */
const config = {
  output: "export",
  trailingSlash: true,
  devIndicators: false,
  webpack(config) {
    // The existing Astro theme imports its small, checked-in reference fragments as text.
    config.module.rules.push({ resourceQuery: /^\?raw$/, type: "asset/source" });
    return config;
  },
};

export default config;
