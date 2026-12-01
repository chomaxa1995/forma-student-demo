import * as auth from "./identity.js";
import { loadContent, preparePhoto, publish } from "./repository.js";

const $ = id => document.getElementById(id);
const modes = {
  login: ["ადმინ პანელი", "შედი მოწვეული ანგარიშით.", "შესვლა"],
  invite: ["მოწვევის მიღება", "შექმენი პაროლი ანგარიშის გასააქტიურებლად.", "გააქტიურება"],
  recovery: ["ახალი პაროლი", "შეიყვანე ახალი პაროლი ანგარიშისთვის.", "პაროლის შენახვა"],
  reset: ["პაროლის აღდგენა", "შეიყვანე შენი ანგარიშის ელფოსტა.", "ბმულის გაგზავნა"]
};
let mode, schema, original, draft, revision;
let loadingPhotos = 0;
let saving = false;
const staged = new Map();
const previews = new Map();

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function message(id, text = "", error = false) {
  $(id).textContent = text;
  $(id).dataset.error = String(error);
}

function authMode(next) {
  mode = next;
  const [title, intro, action] = modes[next];
  $("auth-title").textContent = title;
  $("auth-intro").textContent = intro;
  $("auth-submit").textContent = action;
  $("auth-form").hidden = false;
  const newPassword = next === "invite" || next === "recovery";
  $("email-row").hidden = $("email").disabled = newPassword;
  $("password-row").hidden = $("password").disabled = next === "reset";
  $("password").autocomplete = newPassword ? "new-password" : "current-password";
  $("password").minLength = newPassword ? 8 : 1;
  $("password").value = "";
  $("password-label").textContent = newPassword ? "ახალი პაროლი (მინიმუმ 8 სიმბოლო)" : "პაროლი";
  $("switch-auth").hidden = false;
  $("switch-auth").textContent = next === "login" ? "პაროლი დამავიწყდა" : "შესვლაზე დაბრუნება";
  $("email-link-help").hidden = next !== "login";
  $("email-link-help").open = false;
  $("email-link").value = "";
  message("auth-status");
}

function isImage(group, key) {
  return group === "photos" && key.endsWith("Image");
}

function safePhoto(path) {
  return /^\/uploads\/[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(path);
}

function changes() {
  return Object.entries(schema).flatMap(([group, definition]) =>
    Object.entries(definition.fields)
      .filter(([key]) => original[group][key] !== draft[group][key])
      .map(([key, label]) => ({ group, key, label, value: draft[group][key] }))
  );
}

function updateButtons() {
  $("review").disabled = loadingPhotos > 0 || saving || !changes().length;
}

function photoPreview(img, path) {
  const url = previews.get(path) || (safePhoto(path) ? path : "");
  img.hidden = !url;
  if (url) img.src = url;
  else img.removeAttribute("src");
}

function photoControl(group, key, label) {
  const block = element("div");
  block.className = "photo-control";
  const caption = element("label", label);
  const input = element("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  const img = element("img");
  img.alt = label;
  const hint = element("small", "JPG, PNG ან WebP · მაქსიმუმ 5 მბ");
  const remove = element("button", "საწყისი ილუსტრაციის დაბრუნება");
  remove.type = "button";
  remove.className = "quiet";
  caption.append(input);
  const redraw = () => {
    const path = draft[group][key];
    photoPreview(img, path);
    remove.hidden = !path;
  };
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    input.disabled = true;
    remove.disabled = true;
    loadingPhotos++;
    updateButtons();
    try {
      const path = await preparePhoto(file);
      const url = URL.createObjectURL(file);
      try {
        const test = new Image();
        test.src = url;
        await test.decode();
      } catch {
        URL.revokeObjectURL(url);
        throw new Error("სურათი ვერ გაიხსნა. აირჩიე სხვა ფოტო.");
      }
      if (previews.has(path)) URL.revokeObjectURL(url);
      else previews.set(path, url);
      staged.set(path, file);
      draft[group][key] = path;
      message("editor-status");
      redraw();
    } catch (error) {
      message("editor-status", error.message, true);
    } finally {
      input.value = "";
      input.disabled = false;
      remove.disabled = false;
      loadingPhotos--;
      updateButtons();
    }
  });
  remove.addEventListener("click", () => {
    draft[group][key] = "";
    redraw();
    updateButtons();
  });
  redraw();
  block.append(caption, hint, img, remove);
  return block;
}

function showGroup(group) {
  const definition = schema[group];
  $("section-title").textContent = definition.label;
  for (const button of $("groups").children) {
    button.setAttribute("aria-current", String(button.dataset.group === group));
  }
  $("fields").replaceChildren();
  for (const [key, label] of Object.entries(definition.fields)) {
    if (isImage(group, key)) {
      $("fields").append(photoControl(group, key, label));
      continue;
    }
    const caption = element("label", label);
    const input = element("textarea");
    input.rows = draft[group][key].length > 80 ? 3 : 1;
    input.value = draft[group][key];
    input.addEventListener("input", () => {
      draft[group][key] = input.value;
      updateButtons();
    });
    caption.append(input);
    $("fields").append(caption);
  }
}

async function openEditor() {
  const [user, definitions, data] = await Promise.all([
    auth.profile(), auth.request("/content/schema.json"), loadContent()
  ]);
  // Merge or schema mistakes should never erase an existing content group.
  for (const [group, definition] of Object.entries(definitions)) {
    for (const key of Object.keys(definition.fields)) {
      if (typeof data.value[group]?.[key] !== "string") throw new Error("ველების სია შეიცვალა. განაახლე გვერდი რამდენიმე წამში.");
    }
  }
  schema = definitions;
  revision = data.sha;
  original = data.value;
  draft = structuredClone(original);
  $("account").textContent = user.email;
  $("groups").replaceChildren();
  for (const [group, definition] of Object.entries(schema)) {
    const button = element("button", definition.label);
    button.dataset.group = group;
    button.addEventListener("click", () => showGroup(group));
    $("groups").append(button);
  }
  $("password").value = "";
  $("auth").hidden = true;
  $("editor").hidden = $("logout").hidden = false;
  showGroup(Object.keys(schema)[0]);
  updateButtons();
}

$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  if ($("auth-submit").disabled) return;
  $("auth-submit").disabled = $("switch-auth").disabled = true;
  message("auth-status", "მიმდინარეობს…");
  try {
    if (mode === "reset") {
      await auth.requestRecovery($("email").value);
      authMode("login");
      message("auth-status", "თუ ელფოსტა მოწვეულ ანგარიშს ეკუთვნის, აღდგენის ბმულს მიიღებ.");
    } else {
      if (mode === "login") await auth.login($("email").value, $("password").value);
      else await auth.accept($("password").value);
      authMode("login");
      await openEditor();
    }
  } catch (error) {
    message("auth-status", error.message, true);
  } finally {
    $("auth-submit").disabled = $("switch-auth").disabled = false;
  }
});

$("switch-auth").addEventListener("click", () => authMode(mode === "login" ? "reset" : "login"));

$("email-link-form").addEventListener("submit", event => {
  event.preventDefault();
  const value = $("email-link").value;
  $("email-link").value = "";
  if ($("auth-submit").disabled) return;
  try {
    authMode(auth.openEmailLink(value));
    $("password").focus();
  } catch (error) {
    message("auth-status", error.message, true);
    $("email-link").focus();
  }
});

function dirty() {
  return schema && !$("editor").hidden && (loadingPhotos > 0 || changes().length > 0);
}

window.addEventListener("beforeunload", event => {
  if (dirty()) {
    event.preventDefault();
    event.returnValue = "";
  }
});

$("logout").addEventListener("click", async () => {
  if (saving || loadingPhotos) return;
  if (dirty() && !confirm("ცვლილებები ჯერ არ გამოქვეყნებულა. გსურს გასვლა?")) return;
  $("logout").disabled = true;
  try { await auth.logout(); }
  finally {
    schema = null;
    location.replace("/admin/");
  }
});

$("review").addEventListener("click", () => {
  $("changes").replaceChildren();
  for (const { group, key, label, value } of changes()) {
    const row = element("div");
    row.className = "change";
    row.append(element("h3", schema[group].label + " · " + label));
    if (isImage(group, key) && value) {
      const image = element("img");
      image.className = "change-photo";
      image.alt = label;
      photoPreview(image, value);
      row.append(image);
    } else {
      row.append(element("p", isImage(group, key) ? "საწყისი ილუსტრაცია" : value || "(ცარიელი)"));
    }
    $("changes").append(row);
  }
  message("publish-status");
  $("review-dialog").showModal();
});

$("back").addEventListener("click", () => $("review-dialog").close());
$("review-dialog").addEventListener("cancel", event => { if (saving) event.preventDefault(); });
$("publish").addEventListener("click", async () => {
  if (saving || !changes().length) return;
  saving = $("publish").disabled = $("back").disabled = true;
  message("publish-status", "ცვლილებები ინახება…");
  try {
    const uploads = new Map();
    for (const { group, key, value } of changes()) {
      if (isImage(group, key) && staged.has(value)) uploads.set(value, staged.get(value));
    }
    revision = await publish(revision, draft, uploads);
    original = structuredClone(draft);
    staged.clear();
    $("review-dialog").close();
    message("editor-status", "ცვლილებები შენახულია. Netlify საიტს ავტომატურად განაახლებს.");
  } catch (error) {
    message("publish-status", error.message, true);
  } finally {
    saving = $("publish").disabled = $("back").disabled = false;
    updateButtons();
  }
});

try {
  const initialMode = auth.initializeAuth();
  if (initialMode === "session") await openEditor();
  else authMode(initialMode);
} catch (error) {
  authMode("login");
  message("auth-status", error.message, true);
}
