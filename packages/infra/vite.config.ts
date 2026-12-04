import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      // Not cached: build.sh skips the work itself while requirements.txt is unchanged.
      "build:redact": { command: "sh redact/build.sh", cache: false },
    },
  },
});
