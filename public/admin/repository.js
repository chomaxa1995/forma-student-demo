import { request, json, token } from "./identity.js";

const gateway = "/.netlify/git/github/";
const contentPath = "public/content/site.json";
const conflict = "ამასობაში შიგთავსი შეიცვალა. შეინახე შენი ცვლილებების ასლი, განაახლე გვერდი და თავიდან სცადე.";

async function git(path, method = "GET", data) {
  return request(gateway + path, json(method, data, await token()));
}

export async function loadContent(ref = "main") {
  const file = await git("contents/" + contentPath + "?ref=" + encodeURIComponent(ref));
  if (!file?.sha || file.encoding !== "base64") throw new Error("შიგთავსის ჩატვირთვა ვერ მოხერხდა.");
  const bytes = Uint8Array.from(atob(file.content), char => char.charCodeAt(0));
  return { sha: file.sha, value: JSON.parse(new TextDecoder().decode(bytes)) };
}

async function encodeFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts = [];
  for (let pos = 0; pos < bytes.length; pos += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(pos, pos + 8192)));
  }
  return btoa(parts.join(""));
}

export async function preparePhoto(file) {
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error("აირჩიე მაქსიმუმ 5 მბ ზომის ფოტო.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const signature = Array.from(bytes.slice(0, 12), x => x.toString(16).padStart(2, "0")).join("");
  let extension;
  if (signature.startsWith("ffd8ff")) extension = "jpg";
  if (signature.startsWith("89504e470d0a1a0a")) extension = "png";
  if (signature.startsWith("52494646") && signature.endsWith("57454250")) extension = "webp";
  if (!extension) throw new Error("გამოიყენე JPG, PNG ან WebP ფორმატის ფოტო.");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const name = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, "0")).join("");
  return "/uploads/" + name + "." + extension;
}

export async function publish(originalSha, value, photos) {
  const base = await git("branches/main");
  const head = base.commit.sha;
  const latest = await loadContent(head);
  if (latest.sha !== originalSha) throw new Error(conflict);
  const files = [];
  for (const [path, file] of photos) {
    const blob = await git("git/blobs", "POST", { encoding: "base64", content: await encodeFile(file) });
    files.push({ path: "public" + path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const content = await git("git/blobs", "POST", { encoding: "utf-8", content: JSON.stringify(value, null, 2) + "\n" });
  files.push({ path: contentPath, mode: "100644", type: "blob", sha: content.sha });
  const tree = await git("git/trees", "POST", { base_tree: base.commit.commit.tree.sha, tree: files });
  const commit = await git("git/commits", "POST", { parents: [head], tree: tree.sha, message: "Update Forma site content" });
  // Publish photos and text together, only if main has not advanced in the meantime.
  try { await git("git/refs/heads/main", "PATCH", { sha: commit.sha, force: false }); }
  catch (error) {
    if ([409, 422].includes(error.status)) throw new Error(conflict);
    throw error;
  }
  return content.sha;
}
