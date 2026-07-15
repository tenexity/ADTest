import { defineConfig } from "vite";

// The tracker ships two ways:
//  1. As a demo site (index.html) for local dogfooding and sales demos.
//  2. As a library bundle exposing the <meridian-po-tracker> custom element
//     that drops into a client e-commerce portal (FR-9).
export default defineConfig(({ mode }) => {
  if (mode === "lib") {
    return {
      build: {
        lib: {
          entry: "src/element.ts",
          name: "MeridianPoTracker",
          fileName: "meridian-po-tracker",
          formats: ["es", "umd"],
        },
        outDir: "dist/lib",
        emptyOutDir: true,
      },
    };
  }
  return {
    server: { port: 5178, open: true },
    build: { outDir: "dist/demo", emptyOutDir: true },
  };
});
