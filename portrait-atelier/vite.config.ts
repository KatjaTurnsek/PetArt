import { defineConfig } from "vite";

export default defineConfig(({ command, isPreview }) => ({
    base: command === "build" || isPreview ? "/portrait-atelier/" : "/",
    preview: {
        headers: {
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Embedder-Policy": "require-corp",
        },
    },
}));
