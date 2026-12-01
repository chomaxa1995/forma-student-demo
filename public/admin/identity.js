const identity = "/.netlify/identity";
const storageKey = "forma-editor-session";
let session;
let callback;
let refresh;

export async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", ...options });
  } catch {
    throw new Error("კავშირი შეფერხდა. შეამოწმე ინტერნეტი და ხელახლა სცადე.");
  }
  if (!response.ok) {
    const message = response.status === 429
      ? "ძალიან ბევრი მოთხოვნა გაიგზავნა. ცოტა ხანში ხელახლა სცადე."
      : "მოთხოვნა ვერ შესრულდა. ხელახლა სცადე.";
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export function json(method, data, bearer) {
  const headers = {};
  if (bearer) headers.Authorization = "Bearer " + bearer;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  return { method, headers, body: data === undefined ? undefined : JSON.stringify(data) };
}

function clear() {
  session = null;
  try { sessionStorage.removeItem(storageKey); } catch { /* Session is in memory only. */ }
}

function remember(tokens) {
  if (!tokens?.access_token) throw new Error("სესიის დადასტურება ვერ მოხერხდა.");
  session = {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000
  };
  try { sessionStorage.setItem(storageKey, JSON.stringify(session)); } catch { /* Private browsing. */ }
}

function grant(params) {
  return request(identity + "/token", {
    method: "POST", body: new URLSearchParams(params),
    headers: { "Content-Type": "application/x-www-form-urlencoded" }
  });
}

export async function token() {
  if (!session) throw new Error("შესასვლელად გამოიყენე მოწვეული ანგარიში.");
  if (Date.now() + 45000 >= session.expires) {
    if (!refresh) {
      refresh = grant({ grant_type: "refresh_token", refresh_token: session.refresh })
        .then(remember).finally(() => { refresh = null; });
    }
    await refresh;
  }
  return session.access;
}

export function initializeAuth() {
  const params = new URLSearchParams(location.hash.slice(1));
  const type = params.get("type");
  const raw = params.get("invite_token") || params.get("recovery_token") || params.get("confirmation_token");
  const tokens = params.has("access_token") && ["invite", "signup", "recovery"].includes(type)
    ? Object.fromEntries(params) : null;
  if (raw || tokens || params.has("error") || params.has("error_description")) {
    history.replaceState(null, "", location.pathname + location.search);
    clear();
    if (params.has("error") || params.has("error_description")) throw new Error("ბმული ვადაგასულია. მოითხოვე პაროლის აღდგენა ან ახალი მოწვევა.");
    const mode = params.has("recovery_token") || type === "recovery" ? "recovery" : "invite";
    callback = { mode, raw, tokens };
    return mode;
  }
  try { session = JSON.parse(sessionStorage.getItem(storageKey)); } catch { clear(); }
  return session?.access ? "session" : "login";
}

export function openEmailLink(value) {
  const invalid = new Error("ჩასვი Forma-ს მოწვევის ან პაროლის აღდგენის სრული ბმული.");
  let link;
  try { link = new URL(value.trim()); } catch { throw invalid; }
  const hosts = ["chomakhidze.com.ge", "www.chomakhidze.com.ge", "forma-student-demo.netlify.app"];
  if (link.protocol !== "https:" || !hosts.includes(link.host) || link.username || link.password) throw invalid;
  const entries = Array.from(new URLSearchParams(link.hash.slice(1)));
  if (entries.length !== 1) throw invalid;
  const [key, valueToken] = entries[0];
  if (!["invite_token", "recovery_token"].includes(key) || !/^[a-zA-Z0-9._~-]{1,4096}$/.test(valueToken)) throw invalid;
  // Run the same local callback as an email click, without navigating to the pasted domain.
  history.replaceState(null, "", "/admin/#" + new URLSearchParams([[key, valueToken]]));
  return initializeAuth();
}

export async function profile() {
  return request(identity + "/user", json("GET", undefined, await token()));
}

export async function login(email, password) {
  try { remember(await grant({ grant_type: "password", username: email.trim(), password })); }
  catch (error) {
    if ([400, 401, 403].includes(error.status)) throw new Error("შეამოწმე ელფოსტა და პაროლი. პირველად შესასვლელად გახსენი მოწვევის ბმული.");
    throw error;
  }
}

export async function accept(password) {
  if (!callback) throw new Error("გახსენი ელფოსტით მიღებული ბმული.");
  if (!callback.tokens) {
    const isInvite = callback.mode === "invite";
    const payload = { type: isInvite ? "signup" : "recovery", token: callback.raw };
    if (isInvite) payload.password = password;
    try { callback.tokens = await request(identity + "/verify", json("POST", payload)); }
    catch (error) {
      if ([400, 401, 403, 404, 422].includes(error.status)) {
        throw new Error("გადამოწმება ვერ მოხერხდა. შეამოწმე პაროლი ან მოითხოვე ახალი ბმული.");
      }
      throw error;
    }
    callback.passwordSet = isInvite;
  }
  if (!callback.passwordSet) {
    await request(identity + "/user", json("PUT", { password }, callback.tokens.access_token));
  }
  remember(callback.tokens);
  callback = null;
}

export function requestRecovery(email) {
  return request(identity + "/recover", json("POST", { email: email.trim() }));
}

export async function logout() {
  try {
    if (session) await request(identity + "/logout", json("POST", undefined, await token()));
  } finally { clear(); callback = null; }
}
