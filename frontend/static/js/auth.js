async function getCsrfToken() {
  const response = await fetch("/api/auth/csrf", { credentials: "same-origin" });
  const data = await response.json();
  if (!response.ok || !data.csrf_token) {
    throw new Error("Unable to start a secure session. Please try again.");
  }
  return data.csrf_token;
}

function showAuthMessage(message, success) {
  const element = document.getElementById("authMessage");
  element.textContent = message;
  element.className = success ? "login-success" : "login-error";
  element.hidden = false;
}

document.addEventListener("DOMContentLoaded", () => {
  if (new URLSearchParams(window.location.search).has("created")) {
    showAuthMessage("✅ Account created successfully! Please sign in.", true);
  }

  const form = document.getElementById("loginForm") || document.getElementById("signupForm");
  if (!form) return;

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    try {
      const csrfToken = await getCsrfToken();
      const response = await fetch(form.action, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) {
        showAuthMessage(result.error || `Request failed (${response.status}).`, false);
        return;
      }

      if (form.id === "signupForm") {
        window.location.assign("/login?created=1");
      } else {
        window.location.assign("/");
      }
    } catch (error) {
      showAuthMessage(error.message || "Unable to contact the server. Please try again.", false);
    }
  });
});
