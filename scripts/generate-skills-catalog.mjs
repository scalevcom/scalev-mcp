import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

// Only consume the public mirror. Never follow links or package other files
// from a checkout (Git metadata, plugin configuration, private workspaces).
const root = resolve(process.env.SCALEV_SKILLS_DIR || fileURLToPath(new URL("../../skills/skills/", import.meta.url)));
const skills = [];
const decoder = new TextDecoder("utf-8", { fatal: true });
async function text(path) {
  const data = await readFile(path);
  if (data.length > 256 * 1024 || data.includes(0)) throw new Error(`Invalid skill text: ${path}`);
  return decoder.decode(data);
}

for (const name of (await readdir(root)).sort()) {
  if (!/^scalev-[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new Error(`Invalid skill name: ${name}`);
  const dir = join(root, name);
  if (!(await lstat(dir)).isDirectory()) throw new Error(`Expected skill directory: ${name}`);
  const files = await readdir(dir, { recursive: true, withFileTypes: true });
  if (files.some(file => !file.isFile() && !file.isDirectory())) throw new Error(`Unexpected file type in ${name}`);
  const source = (await text(join(dir, "SKILL.md"))).replaceAll("\r\n", "\n");
  const parts = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]+)$/);
  if (!parts) throw new Error(`Missing SKILL.md frontmatter: ${name}`);
  const meta = parse(parts[1]);
  const instructions = parts[2].trim();
  if (meta?.name !== name || typeof meta.description !== "string" || !meta.description.trim() || !instructions) {
    throw new Error(`Invalid SKILL.md: ${name}`);
  }
  const resources = [];
  for (const file of files) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name).slice(dir.length + 1).replaceAll("\\", "/");
    if (path === "SKILL.md") continue;
    if (!/^(references|assets)\/([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(md|ya?ml|json|txt)$/.test(path)) {
      throw new Error(`Unsupported public resource in ${name}: ${path}`);
    }
    resources.push({ path, content: await text(join(dir, path)) });
  }
  resources.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const version = createHash("sha256").update(source).update(JSON.stringify(resources)).digest("hex");
  skills.push({ name, description: meta.description.trim(), version, instructions, resources });
}
if (!skills.length) throw new Error("Empty official skills catalog");
const output = "// Generated from scalevcom/skills by scripts/generate-skills-catalog.mjs. Do not edit.\n" +
  "export const SKILLS = " + JSON.stringify(skills, null, 2) + ";\n";
await writeFile(new URL("../src/generated/skillsCatalog.ts", import.meta.url), output);
