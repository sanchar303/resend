const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const state = {
  currentView: "dashboard",
  config: null,
  apiReady: false,
  pendingSendKey: null,
  pendingSendFingerprint: null,
  pendingBatchKey: null,
  pendingBatchFingerprint: null,
};

function toast(message, type = "success") {
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  $("#toast-region").append(node);
  window.setTimeout(() => node.remove(), 4300);
}

function setFeedback(selector, message, error = false) {
  const node = $(selector);
  if (!node) return;
  node.textContent = message || "";
  node.classList.toggle("error", Boolean(error));
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    body: options.body !== undefined && typeof options.body !== "string" ? JSON.stringify(options.body) : options.body,
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { data = { message: raw }; }
  if (!response.ok) {
    const detail = data?.message || data?.error || data?.name || `Request failed (${response.status})`;
    throw new Error(`${detail}${data?.statusCode ? ` · ${data.statusCode}` : ""}`);
  }
  return data;
}

function setToday() {
  $("#today-label").textContent = new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "2-digit", month: "short", timeZone: "Asia/Kathmandu",
  }).format(new Date()).toUpperCase();
}

function switchView(view) {
  const valid = ["dashboard", "compose", "batch"];
  if (!valid.includes(view)) return;
  state.currentView = view;
  $$(".view").forEach((node) => node.classList.toggle("active", node.id === `view-${view}`));
  $$(".nav-item").forEach((node) => node.classList.toggle("active", node.dataset.view === view));
  const labels = { dashboard: "HOME", compose: "COMPOSE", batch: "BATCH SEND" };
  $("#topbar-section").textContent = labels[view];
  if (view === "compose") setPreview();
}

function setConnection(ready, copy) {
  state.apiReady = Boolean(ready);
  $("#sidebar-api-state").textContent = state.apiReady ? "READY" : "SETUP";
  $("#sidebar-api-copy").textContent = copy;
  $(".connection-dot").style.background = state.apiReady ? "#79a892" : "#c98278";
}

async function initialiseSecurity() {
  try {
    state.config = await api("/config");
    const sender = state.config.senderLabel || "Sender not configured";
    $("#sender-display").textContent = sender;
    $("#recipient-display").textContent = state.config.recipientLabel || "Test inbox not configured";
    $("#to-input").value = state.config.recipientAddress || "";
    $("#to-input").readOnly = true;
    if (state.config.ready) {
      setConnection(true, "Resend is connected. Test emails are routed to the configured inbox.");
      setFeedback("#setup-feedback", "Ready to send. For Resend testing, all deliveries go to the Resend test simulator.");
    } else {
      setConnection(false, "Add the Resend API key as one Cloudflare encrypted secret.");
      setFeedback("#setup-feedback", "The site is deployed, but the Resend API key has not been added to Cloudflare yet.", true);
    }
    setPreview();
  } catch (error) {
    setConnection(false, error.message);
    setFeedback("#setup-feedback", error.message, true);
  }
}

function setPreview() {
  const subject = $("#subject-input").value.trim();
  const recipient = $("#to-input").value.trim();
  $("#preview-subject").textContent = subject || "Your subject line";
  $("#preview-to").textContent = recipient || "recipient@example.com";
  const html = $("#html-input").value || "<h3>Your message starts here.</h3><p>Write your email in the editor to see a basic preview.</p>";
  const style = `<style>body{font:13px Arial,sans-serif;color:#30363b;line-height:1.55;margin:0;padding:0;overflow-wrap:anywhere}h1,h2,h3{font-family:Arial,sans-serif;line-height:1.25}a{color:#8a6845}img{max-width:100%;height:auto}</style>`;
  $("#email-preview-frame").srcdoc = `<!doctype html><html><head><meta charset="utf-8">${style}</head><body>${html}</body></html>`;
}

function localScheduleToIso() {
  const value = $("#schedule-input").value;
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function validSinglePayload() {
  const to = $("#to-input").value.trim();
  const subject = $("#subject-input").value.trim();
  const html = $("#html-input").value.trim();
  const text = $("#text-input").value.trim();
  if (!to || !subject || (!html && !text)) throw new Error("Add a subject and HTML or plain-text content.");
  if (to.includes(",") || to.includes(";")) throw new Error("Use one recipient per message. Use batch send for multiple separate deliveries.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("Enter a valid recipient email address.");
  const body = { to, subject, ...(html ? { html } : {}), ...(text ? { text } : {}) };
  if ($("#schedule-toggle").checked) {
    const scheduledAt = localScheduleToIso();
    const when = scheduledAt ? Date.parse(scheduledAt) : NaN;
    if (!Number.isFinite(when) || when <= Date.now() + 60_000) throw new Error("Choose a valid time at least one minute in the future.");
    if (when > Date.now() + 30 * 86400_000) throw new Error("Scheduling is limited to 30 days ahead.");
    body.scheduled_at = scheduledAt;
  }
  return body;
}

async function sendEmail(event) {
  event.preventDefault();
  const button = $("#send-button");
  let body;
  try {
    if (!state.apiReady) throw new Error("The Resend API key has not been configured on the server yet.");
    body = validSinglePayload();
      const fingerprint = JSON.stringify(body);
    if (state.pendingSendFingerprint !== fingerprint) {
      state.pendingSendFingerprint = fingerprint;
      state.pendingSendKey = crypto.randomUUID();
    }
    button.disabled = true;
      button.innerHTML = "<span>Sending…</span><span>…</span>";
    setFeedback("#compose-feedback", "Submitting to Resend…");
    const result = await api("/emails", {
      method: "POST",
      body,
      headers: { "Idempotency-Key": state.pendingSendKey },
    });
    const id = result.id || result.data?.id || "accepted";
    setFeedback("#compose-feedback", `${body.scheduled_at ? "Email scheduled" : "Email accepted"} by Resend. Message ID: ${id}`);
    toast(body.scheduled_at ? "Email scheduled successfully." : "Email accepted by Resend.");
    state.pendingSendKey = null;
    state.pendingSendFingerprint = null;
    $("#compose-form").reset();
    $("#schedule-control").hidden = true;
    setPreview();
  } catch (error) {
    setFeedback("#compose-feedback", error.message, true);
    toast(error.message, "error");
  } finally {
    if (button.disabled) button.disabled = false;
    button.innerHTML = "<span>Send email</span><span>↗</span>";
  }
}

function updateBatchCount() {
  const raw = $("#batch-json").value.trim();
  if (!raw) { $("#batch-count").textContent = "0 messages detected"; return; }
  try {
    const payload = JSON.parse(raw);
    $("#batch-count").textContent = `${Array.isArray(payload) ? payload.length : "Invalid"} ${Array.isArray(payload) && payload.length === 1 ? "message" : "messages"} detected`;
  } catch {
    $("#batch-count").textContent = "JSON needs attention";
  }
}

function validateBatch(rawPayload) {
  if (!Array.isArray(rawPayload) || rawPayload.length < 1 || rawPayload.length > 4) {
    throw new Error("Provide an array containing between 1 and 4 messages for this public test setup.");
  }
  return rawPayload.map((email, index) => {
    if (!email || typeof email !== "object" || Array.isArray(email)) throw new Error(`Message ${index + 1} must be an object.`);
    const subject = String(email.subject || "").trim();
    const html = typeof email.html === "string" ? email.html.trim() : "";
    const text = typeof email.text === "string" ? email.text.trim() : "";
    if (!subject || (!html && !text)) throw new Error(`Message ${index + 1} needs a subject and html or text.`);
    if (email.scheduled_at) throw new Error("Batch scheduling is not enabled. Schedule individual messages in Compose.");
    return { subject, ...(html ? { html } : {}), ...(text ? { text } : {}) };
  });
}

async function sendBatch() {
  const button = $("#batch-send-button");
  try {
    if (!state.apiReady) throw new Error("The Resend API key has not been configured on the server yet.");
    const payload = validateBatch(JSON.parse($("#batch-json").value));
      if (!window.confirm(`Send ${payload.length} test email${payload.length === 1 ? "" : "s"} to delivered@resend.dev?`)) return;
    const fingerprint = JSON.stringify(payload);
    if (state.pendingBatchFingerprint !== fingerprint) {
      state.pendingBatchFingerprint = fingerprint;
      state.pendingBatchKey = crypto.randomUUID();
    }
    button.disabled = true;
    button.innerHTML = "<span>Sending batch…</span><span>…</span>";
    setFeedback("#batch-feedback", "Submitting batch to Resend…");
    const result = await api("/emails/batch", {
      method: "POST",
      body: { messages: payload },
      headers: { "Idempotency-Key": state.pendingBatchKey },
    });
    const accepted = Array.isArray(result.data) ? result.data.length : payload.length;
    setFeedback("#batch-feedback", `Batch accepted by Resend. ${accepted} response record(s) returned.`);
    toast("Batch request accepted by Resend.");
    state.pendingBatchKey = null;
    state.pendingBatchFingerprint = null;
    $("#batch-json").value = "";
    updateBatchCount();
  } catch (error) {
    setFeedback("#batch-feedback", error.message, true);
    toast(error.message, "error");
  } finally {
    button.disabled = false;
    button.innerHTML = "<span>Send batch</span><span>↗</span>";
  }
}

async function init() {
  setToday();
  switchView("dashboard");
  setConnection(false, "Checking server-side sender configuration…");
  await initialiseSecurity();
}

$$(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
$$("[data-go]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.go)));
$("#compose-form").addEventListener("submit", sendEmail);
$("#schedule-toggle").addEventListener("change", () => { $("#schedule-control").hidden = !$("#schedule-toggle").checked; });
["#subject-input", "#to-input", "#html-input"].forEach((selector) => $(selector).addEventListener("input", setPreview));
$("#batch-json").addEventListener("input", updateBatchCount);
$("#format-json").addEventListener("click", () => {
  try {
    $("#batch-json").value = JSON.stringify(JSON.parse($("#batch-json").value), null, 2);
    updateBatchCount();
    setFeedback("#batch-feedback", "JSON formatted.");
  } catch {
    setFeedback("#batch-feedback", "Cannot format invalid JSON.", true);
  }
});
$("#batch-send-button").addEventListener("click", sendBatch);

init();
