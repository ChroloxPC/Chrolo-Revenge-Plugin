import { mkdir, readdir, readFile, writeFile } from "fs/promises";
import { createHash } from "crypto";
import { extname } from "path";
import { rollup } from "rollup";
import commonjs from "@rollup/plugin-commonjs";
import nodeResolve from "@rollup/plugin-node-resolve";
import ts from "typescript";

const tsExtensions = new Set([".ts", ".tsx", ".mts", ".cts", ".jsx"]);

const tsTransformPlugin = {
    name: "typescript-transpile",
    transform(code, id) {
        const ext = extname(id);
        if (!tsExtensions.has(ext)) return null;

        const result = ts.transpileModule(code, {
            fileName: id,
            compilerOptions: {
                target: ts.ScriptTarget.ES2020,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.React,
                jsxFactory: "React.createElement",
                jsxFragmentFactory: "React.Fragment",
                esModuleInterop: true,
                importHelpers: false,
                sourceMap: false,
            },
        });

        return {
            code: result.outputText,
            map: null,
        };
    },
};

const plugins = [
    nodeResolve({ extensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".json"] }),
    commonjs(),
    tsTransformPlugin,
];

await mkdir("./dist", { recursive: true });

for (const plug of await readdir("./plugins")) {
    const manifestPath = `./plugins/${plug}/manifest.json`;
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const outDir = `./dist/${plug}`;
    const outPath = `${outDir}/index.js`;

    await mkdir(outDir, { recursive: true });

    const bundle = await rollup({
        input: `./plugins/${plug}/${manifest.main}`,
        external(id) {
            return id.startsWith("@vendetta") || id === "react" || id === "react-native";
        },
        onwarn(warning, warn) {
            if (warning.code === "THIS_IS_UNDEFINED") return;
            warn(warning);
        },
        plugins,
    });

    await bundle.write({
        file: outPath,
        format: "iife",
        compact: true,
        exports: "named",
        globals(id) {
            if (id.startsWith("@vendetta")) return id.substring(1).replace(/\//g, ".");
            if (id === "react") return "vendetta.metro.common.React";
            if (id === "react-native") return "vendetta.metro.common.ReactNative";
            return null;
        },
    });
    await bundle.close();

    const builtBytes = await readFile(outPath);
    manifest.hash = createHash("sha256").update(builtBytes).digest("hex");
    manifest.main = "index.js";
    await writeFile(`${outDir}/manifest.json`, JSON.stringify(manifest, null, 2));

    console.log(`Built ${manifest.name} -> ${outDir} (sha256: ${manifest.hash})`);
}
