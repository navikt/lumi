import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

// TanStack builds the client before the server. Hash the final bytes, including
// sourceMappingURL, and keep the hashes in the server build, never on the CDN.
export function assetIntegrity(): Plugin {
  const integrity: Record<string, string> = {};
  const moduleId = "virtual:lumi-integrity";
  let entry: string | undefined;
  let transformed = false;

  return {
    name: "lumi-asset-integrity",
    enforce: "post",

    writeBundle(options, bundle) {
      if (this.environment.name !== "client") return;
      if (!options.dir) throw new Error("Missing client output directory");
      const base = this.environment.config.base;
      for (const file of Object.values(bundle)) {
        if (!/\.(js|css)$/.test(file.fileName)) continue;
        const url = base + file.fileName;
        const bytes = readFileSync(resolve(options.dir, file.fileName));
        integrity[url] =
          "sha384-" + createHash("sha384").update(bytes).digest("base64");
        if (file.type === "chunk" && file.isEntry) {
          if (entry) throw new Error("Expected one browser entry point");
          entry = url;
        }
      }
    },
    resolveId(source) {
      if (source === moduleId) return "\0" + moduleId;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      if (this.environment.config.command !== "build")
        return "export default undefined";
      if (this.environment.name === "client") {
        return 'export default JSON.parse(document.getElementById("lumi-integrity")?.textContent ?? "{}").integrity';
      }
      if (!entry) throw new Error("Missing client integrity metadata");
      return "export default " + JSON.stringify(integrity);
    },
    transform(code, id) {
      if (
        this.environment.config.command !== "build" ||
        this.environment.name !== "ssr" ||
        !id.endsWith("tanstack-start-manifest:v")
      )
        return;
      // Scripts renders the entry from this manifest. transformAssets only
      // accepts href and crossOrigin, so attach SRI to the script attrs here.
      if (!entry) throw new Error("Missing browser entry");
      const src = JSON.stringify(entry);
      const hash = JSON.stringify(integrity[entry]);
      return code.replace(
        /(["']?src["']?\s*:\s*)("[^"]+")/g,
        (match, key, value) => {
          if (value !== src) return match;
          transformed = true;
          return `${key}${src},integrity:${hash},crossOrigin:"anonymous"`;
        },
      );
    },
    generateBundle() {
      if (this.environment.name === "ssr" && !transformed) {
        throw new Error("Could not protect the TanStack entry script");
      }
    },
  };
}
