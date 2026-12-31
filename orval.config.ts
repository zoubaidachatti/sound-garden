import { defineConfig } from "orval";

export default defineConfig({
  gardens: {
    input: "./openapi/gardens.yaml",
    output: {
      mode: "single",
      target: "./src/lib/api/generated/gardens.ts",
      schemas: "./src/lib/api/generated/models",
      client: "fetch",
      clean: true,
    },
  },
});
