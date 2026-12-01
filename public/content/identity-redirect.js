// Invitation and password-reset emails may open the public home page.
const identityParams = new URLSearchParams(window.location.hash.slice(1));
const identityKeys = ["invite_token", "recovery_token", "confirmation_token", "email_change_token", "access_token", "error", "error_description"];
if (identityKeys.some((key) => identityParams.has(key))) {
  window.location.replace("/admin/" + window.location.hash);
}
