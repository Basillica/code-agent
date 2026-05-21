import * as fs from "fs";
import * as path from "path";

export interface CodebaseIndexSummary {
    fileTree: string[];
    structuralSignatures: Record<string, string[]>;
}

export class CodebaseIndexer {
    private static IGNORED_DIRECTORIES = new Set([
        "node_modules",
        ".git",
        "dist",
        "venv",
        ".venv",
        "__pycache__",
        "staticfiles",
        ".pytest_cache",
    ]);

    private static TARGET_EXTENSIONS = new Set([
        ".ts",
        ".js",
        ".py",
        ".go",
        ".json",
        ".html",
        ".css",
    ]);

    /**
     * Scans the workspace dynamically to map code layouts and signatures
     */
    public static scanWorkspace(basePath: string): CodebaseIndexSummary {
        const fileTree: string[] = [];
        const structuralSignatures: Record<string, string[]> = {};

        function walk(dir: string) {
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                const relativePath = path.relative(basePath, fullPath);
                const stat = fs.statSync(fullPath);

                if (stat.isDirectory()) {
                    if (!CodebaseIndexer.IGNORED_DIRECTORIES.has(item)) {
                        walk(fullPath);
                    }
                } else if (stat.isFile()) {
                    const ext = path.extname(item);
                    if (CodebaseIndexer.TARGET_EXTENSIONS.has(ext)) {
                        fileTree.push(relativePath);

                        // Extract lightweight logical structural signatures for Python/TypeScript
                        if (ext === ".py" || ext === ".ts") {
                            const fileContent = fs.readFileSync(fullPath, "utf-8");
                            const signatures =
                                CodebaseIndexer.extractSignatures(fileContent);
                            if (signatures.length > 0) {
                                structuralSignatures[relativePath] = signatures;
                            }
                        }
                    }
                }
            }
        }

        walk(basePath);
        return { fileTree, structuralSignatures };
    }

    /**
     * Fast regex parsing step to extract high-level code anchors
     */
    private static extractSignatures(content: string): string[] {
        const lines = content.split("\n");
        const declarations: string[] = [];

        // Match Python functions/classes & TS classes/interfaces/functions
        const pattern =
            /^\s*(def |class |export function |export interface |export class )\s*([a-zA-Z0-9_]+)/;

        for (const line of lines) {
            const match = line.match(pattern);
            if (match) {
                declarations.push(line.trim());
            }
        }

        return declarations;
    }
}
