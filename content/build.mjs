import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "public");
const destination = process.argv[2] ? resolve(process.argv[2]) : join(root, "dist");
const content = JSON.parse(await readFile(join(source, "content/site.json"), "utf8"));
const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(value) {
  if (typeof value !== "string") throw new Error("Every content field must be a string");
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

// Editable text markers occur on leaf elements, preserving surrounding layout and form values.
const textMarker = /(<([a-z][a-z0-9]*)\b[^<>]*?\bdata-text="(\w+)\.(\w+)"[^<>]*>)[^<>]*(<\/\2>)/g;
const photoMarker = /<template data-photo="(\w+)"><\/template>/g;

function render(template) {
  const withText = template.replace(textMarker, (_, openingTag, tag, group, field, closingTag) => {
    return openingTag + escapeHtml(content[group][field]) + closingTag;
  });
  return withText.replace(photoMarker, (_, name) => {
    const src = content.photos[name + "Image"];
    if (src === "") return "";
    if (typeof src !== "string" || !/^\/uploads\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|gif|avif)$/.test(src)) {
      throw new Error("Invalid image path for " + name);
    }
    const alt = escapeHtml(content.photos[name + "Alt"]);
    return '<img src="' + src + '" alt="' + alt + '" decoding="async">';
  });
}

// An optional output path must be new. Only the project's default build directory is replaced.
if (!process.argv[2]) await rm(destination, { recursive: true, force: true });
await mkdir(destination);
await cp(source, destination, { recursive: true });
for (const file of ["index.html", "lab.html"]) {
  const template = await readFile(join(source, file), "utf8");
  await writeFile(join(destination, file), render(template));
}
