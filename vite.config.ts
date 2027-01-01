import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 3000,
    strictPort: true,
    fs: {
      deny: [
        "**/*.csv",
        "**/*.xlsx",
        "**/*.journal",
        "**/{private,exports,data,backups}/**",
        "**/.git/**",
        "**/.env*",
        "**/*.{crt,pem,key}",
      ],
    },
  },
});
