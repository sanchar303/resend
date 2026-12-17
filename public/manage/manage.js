(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const state = {
    section: "overview",
    rows: [],
    cursorStack: [],
    after: null,
    hasMore: false,
    selected: null,
    resourcePath: "",
    busy: false
  };

  const resources = {
    emails: { title: "Emails", eyebrow: "MESSAGING", description: "Send messages, review email activity, inspect details and manage scheduled messages.", path: "/emails", create: true, defaultBody: { from: "Resend Patch <onboarding@resend.dev>", to: ["koirala57111@gmail.com"], subject: "Test message", html: "<p>Your message here.</p>" }, hint: "Use the request composer for cancel, share, attachments, metrics and batch operations." },
    inboxes: { title: "Inboxes", eyebrow: "MESSAGING", description: "Manage inbound mailboxes, threads, replies, labels and drafts.", path: "/inboxes", create: true, hint: "Open the request composer for inbox threads, labels, drafts, replies and forwards." },
    templates: { title: "Templates", eyebrow: "MESSAGING", description: "Create, edit, publish, duplicate and remove your email templates.", path: "/templates", create: true, hint: "Publish a template with POST /templates/{id}/publish." },
    webhooks: { title: "Webhooks", eyebrow: "MESSAGING", description: "Manage event endpoints, subscriptions, signing secrets and delivery attempts.", path: "/webhooks", create: true, hint: "Open a webhook, then use the request composer for event history, attempts, replay and signing-secret rotation." },
    logs: { title: "Logs", eyebrow: "OBSERVABILITY", description: "Inspect Resend API request logs and troubleshoot failed operations.", path: "/logs", create: false, hint: "Logs are read-only. Use Resend query filters to narrow results." },
    automations: { title: "Automations", eyebrow: "AUTOMATION", description: "Manage event-driven email workflows and inspect their runs.", path: "/automations", create: true, hint: "Use the request composer to inspect runs, duplicate, stop, update or remove automations." },
    audiences: { title: "Audiences", eyebrow: "AUDIENCE", description: "Manage audience groups using Resend Segments.", path: "/segments", create: true, hint: "Resend's Audiences API is deprecated; this section uses Segments, its current replacement." },
    contacts: { title: "Contacts", eyebrow: "AUDIENCE", description: "Manage subscriber records, properties, segment membership and topics.", path: "/contacts", create: true, hint: "Use the request composer for nested contact segments, topics and custom properties." },
    broadcasts: { title: "Broadcasts", eyebrow: "CAMPAIGNS", description: "Prepare, schedule and manage broadcast campaigns.", path: "/broadcasts", create: true, hint: "Sending a broadcast is an account action. Check recipients and content before using its send endpoint." },
    events: { title: "Events", eyebrow: "AUTOMATION", description: "Manage event definitions and trigger automation workflows.", path: "/events", create: true, hint: "Use the request composer to create, update, send or inspect event definitions." }
  };

  const els = {
    nav: [...document.querySelectorAll("[data-section]")],
    title: $("#section-title"), eyebrow: $("#section-eyebrow"), description: $("#section-description"), breadcrumb: $("#breadcrumb-current"),
    refresh: $("#refresh-button"), newButton: $("#new-button"), newLabel: $("#new-button-label"),
    overviewGrid: $("#overview-grid"), overviewLower: $("#overview-lower"), resourcePanel: $("#resource-panel"), requestPanel: $("#request-panel"), detailPanel: $("#detail-panel"),
    context: $("#resource-context"), filter: $("#filter-input"), pageSize: $("#page-size"), tableHead: $("#table-head"), tableBody: $("#table-body"), tableWrap: $("#table-wrap"),
    empty: $("#empty-state"), emptyDescription: $("#empty-description"), resultCount: $("#result-count"), previous: $("#previous-page"), next: $("#next-page"),
    requestForm: $("#api-request-form"), requestMethod: $("#request-method"), requestPath: $("#request-path"), requestBody: $("#request-body"), responseStatus: $("#response-status"), responseOutput: $("#response-output"),
    detailTitle: $("#detail-title"), detailJson: $("#detail-json"), detailActions: $("#detail-actions"),
    modal: $("#json-modal"), modalTitle: $("#modal-title"), modalForm: $("#modal-form"), modalMethod: $("#modal-method"), modalPath: $("#modal-path"), modalJson: $("#modal-json"),
    notice: $("#notice"), connection: $("#connection-pill"), toast: $("#toast"), mobileMenu: $("#mobile-menu"), sidebar: $("#sidebar")
  };

  function showToast(message, kind = "") {
    els.toast.textContent = message;
    els.toast.className = `toast is-visible${kind ? ` ${kind}` : ""}`;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => { els.toast.className = "toast"; }, 3200);
  }

  function showNotice(message, kind = "error") {
    els.notice.hidden = !message;
    els.notice.textContent = message || "";
    els.notice.className = `notice ${kind}`;
  }

  function setConnection(connected, label) {
    els.connection.classList.toggle("is-connected", Boolean(connected));
    els.connection.querySelector("span").textContent = label;
  }

  function safeString(value) {
    if (value === null || value === undefined) return "—";
    if (typeof value === "object") return Array.isArray(value) ? value.join(", ") : JSON.stringify(value);
    return String(value);
  }

  function normalizeRows(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.data)) return payload.data;
    if (payload && payload.data && Array.isArray(payload.data.data)) return payload.data.data;
    if (payload && Array.isArray(payload.items)) return payload.items;
    if (payload && Array.isArray(payload.contacts)) return payload.contacts;
    if (payload && Array.isArray(payload.webhooks)) return payload.webhooks;
    return [];
  }

  async function api(path, options = {}) {
    const normalized = path.startsWith("/") ? path : `/${path}`;
    const response = await fetch(`/api/admin/resend${normalized}`, {
      method: options.method || "GET",
      headers: {
        accept: "application/json",
        ...(options.body !== undefined ? { "content-type": "application/json" } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      cache: "no-store",
      credentials: "same-origin"
    });
    const raw = await response.text();
    let result;
    try { result = raw ? JSON.parse(raw) : {}; } catch { result = { message: raw || "The API returned an unreadable response." }; }
    if (!response.ok) {
      const message = result.message || result.error || `Resend request failed (${response.status}).`;
      const error = new Error(message);
      error.status = response.status;
      error.payload = result;
      throw error;
    }
    return result;
  }

  function showRequestPanel(path = "", method = "GET", body = "") {
    els.requestPanel.hidden = false;
    els.detailPanel.hidden = true;
    els.requestPath.value = path;
    els.requestMethod.value = method;
    els.requestBody.value = body;
    els.responseStatus.textContent = "Not run";
    els.responseOutput.textContent = "Request results will appear here.";
    els.requestPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderTable(rows) {
    const keys = ["name", "email", "subject", "endpoint", "status", "type", "created_at", "id"];
    const first = rows[0] || {};
    let columns = keys.filter((key) => Object.prototype.hasOwnProperty.call(first, key));
    if (!columns.length) columns = Object.keys(first).filter((key) => typeof first[key] !== "object").slice(0, 6);
    if (!columns.includes("id") && first.id) columns.push("id");
    if (!columns.length) columns = ["record"];

    els.tableHead.replaceChildren();
    const headRow = document.createElement("tr");
    columns.forEach((key) => {
      const th = document.createElement("th");
      th.textContent = key.replace(/_/g, " ").toUpperCase();
      headRow.appendChild(th);
    });
    const actionHead = document.createElement("th");
    actionHead.textContent = "";
    headRow.appendChild(actionHead);
    els.tableHead.appendChild(headRow);

    els.tableBody.replaceChildren();
    rows.forEach((row, index) => {
      const tr = document.createElement("tr");
      columns.forEach((key) => {
        const td = document.createElement("td");
        if (key === "status") {
          const badge = document.createElement("span");
          badge.className = `status-badge ${String(row[key] || "").toLowerCase().replace(/[^a-z0-9_-]/g, "")}`;
          badge.textContent = safeString(row[key]);
          td.appendChild(badge);
        } else {
          td.textContent = key === "created_at" && row[key] ? formatDate(row[key]) : safeString(key === "record" ? row : row[key]);
          td.title = safeString(row[key]);
        }
        tr.appendChild(td);
      });
      const action = document.createElement("td");
      const button = document.createElement("button");
      button.className = "row-action";
      button.type = "button";
      button.textContent = "Inspect";
      button.dataset.rowIndex = String(index);
      action.appendChild(button);
      tr.appendChild(action);
      els.tableBody.appendChild(tr);
    });

    const hasRows = rows.length > 0;
    els.tableWrap.hidden = !hasRows;
    els.empty.hidden = hasRows;
    els.emptyDescription.textContent = state.section === "audiences"
      ? "No segments were returned. Create a segment or adjust your account filters."
      : `No ${resources[state.section]?.title.toLowerCase() || "records"} were returned.`;
    els.resultCount.textContent = `${rows.length} record${rows.length === 1 ? "" : "s"}`;
    els.previous.disabled = state.cursorStack.length === 0;
    els.next.disabled = !state.hasMore || rows.length === 0;
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return safeString(value);
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }

  async function loadResource({ reset = true } = {}) {
    const config = resources[state.section];
    if (!config) return;
    if (reset) {
      state.cursorStack = [];
      state.after = null;
    }
    const limit = Number(els.pageSize.value || 20);
    const query = new URLSearchParams({ limit: String(limit) });
    if (state.after) query.set("after", state.after);
    if (state.section === "logs") query.set("limit", String(Math.min(limit, 100)));

    els.tableBody.innerHTML = `<tr><td class="loading-cell" colspan="9">Loading ${config.title.toLowerCase()}…</td></tr>`;
    els.tableWrap.hidden = false;
    els.empty.hidden = true;
    els.resultCount.textContent = "Loading…";
    try {
      const response = await api(`${config.path}?${query.toString()}`);
      const rows = normalizeRows(response);
      state.rows = rows;
      state.hasMore = Boolean(response.has_more || response.data?.has_more);
      renderTable(rows);
      showNotice("", "");
    } catch (error) {
      state.rows = [];
      renderTable([]);
      showNotice(error.message + (error.status === 401 ? " Cloudflare Access may need a fresh sign-in." : ""));
    }
  }

  async function inspectRow(row) {
    if (!row || !row.id) {
      els.detailTitle.textContent = "Record details";
      els.detailJson.textContent = JSON.stringify(row, null, 2);
      els.detailActions.replaceChildren();
      els.detailPanel.hidden = false;
      els.resourcePanel.hidden = true;
      return;
    }
    const path = `${resources[state.section].path}/${encodeURIComponent(row.id)}`;
    try {
      const details = await api(path);
      state.selected = { row, path, details };
      els.detailTitle.textContent = row.name || row.email || row.subject || row.id;
      els.detailJson.textContent = JSON.stringify(details, null, 2);
      els.detailActions.replaceChildren();
      addDetailAction("Use in request composer", () => showRequestPanel(path, "GET"));
      addDetailAction("Update with PATCH", () => showRequestPanel(path, "PATCH", JSON.stringify(row, null, 2)));
      if (state.section !== "emails" && state.section !== "logs") {
        addDetailAction("Delete resource", () => {
          if (window.confirm("Delete this resource in Resend? This cannot always be undone.")) {
            runApiRequest(path, "DELETE", undefined);
          }
        }, "danger");
      }
      if (state.section === "emails") {
        addDetailAction("Cancel scheduled email", () => showRequestPanel(`${path}/cancel`, "POST", "{}"));
        addDetailAction("List attachments", () => showRequestPanel(`${path}/attachments`, "GET"));
      }
      if (state.section === "webhooks") {
        addDetailAction("List webhook events", () => showRequestPanel(`${path}/events`, "GET"));
        addDetailAction("Rotate signing secret", () => {
          if (window.confirm("Rotate this webhook signing secret? You must immediately update RESEND_WEBHOOK_SECRET in Cloudflare.")) {
            showRequestPanel(`${path}/signing-secret/rotate`, "POST", "{}");
          }
        }, "danger");
      }
      if (state.section === "automations") addDetailAction("View automation runs", () => showRequestPanel(`${path}/runs`, "GET"));
      els.detailPanel.hidden = false;
      els.resourcePanel.hidden = true;
      els.requestPanel.hidden = true;
      els.detailPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      showNotice(error.message);
    }
  }

  function addDetailAction(label, callback, variant = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${variant === "danger" ? "button-danger" : "button-secondary"}`;
    button.textContent = label;
    button.addEventListener("click", callback);
    els.detailActions.appendChild(button);
  }

  async function runApiRequest(path, method, body) {
    try {
      const result = await api(path, { method, body });
      els.responseStatus.textContent = "Success";
      els.responseStatus.className = "response-success";
      els.responseOutput.textContent = JSON.stringify(result, null, 2);
      showToast("Resend request completed.", "success");
      if (!els.resourcePanel.hidden) await loadResource({ reset: false });
      if (state.section !== "overview" && resources[state.section]) await loadResource({ reset: false });
      return result;
    } catch (error) {
      els.responseStatus.textContent = `Error${error.status ? ` · ${error.status}` : ""}`;
      els.responseStatus.className = "response-error";
      els.responseOutput.textContent = JSON.stringify(error.payload || { error: error.message }, null, 2);
      showNotice(error.message);
      return null;
    }
  }

  function setSection(section) {
    if (section !== "overview" && !resources[section]) return;
    state.section = section;
    state.rows = [];
    els.nav.forEach((item) => item.classList.toggle("is-active", item.dataset.section === section));
    const config = section === "overview" ? null : resources[section];
    const title = config ? config.title : "Overview";
    els.title.textContent = title;
    els.eyebrow.textContent = config ? config.eyebrow : "ACCOUNT";
    els.description.textContent = config ? config.description : "Your Resend account, from one place.";
    els.breadcrumb.textContent = title;
    els.newButton.hidden = !config || !config.create;
    els.newLabel.textContent = config ? `New ${config.title.replace(/s$/, "")}` : "New";
    els.overviewGrid.hidden = section !== "overview";
    els.overviewLower.hidden = section !== "overview";
    els.resourcePanel.hidden = section === "overview";
    els.detailPanel.hidden = true;
    els.requestPanel.hidden = true;
    els.sidebar.classList.remove("is-open");
    showNotice("", "");
    if (config) {
      els.context.textContent = config.hint;
      loadResource();
    } else {
      loadOverview();
    }
    history.replaceState(null, "", section === "overview" ? "/manage/" : `/manage/#${section}`);
  }

  async function loadOverview() {
    setConnection(false, "Loading account");
    const jobs = [
      ["emails", "/emails?limit=8", "stat-emails"],
      ["templates", "/templates?limit=100", "stat-templates"],
      ["webhooks", "/webhooks", "stat-webhooks"],
      ["automations", "/automations?limit=100", "stat-automations"]
    ];
    const results = await Promise.all(jobs.map(async ([name, path, statId]) => {
      try {
        const data = await api(path);
        const rows = normalizeRows(data);
        $( `#${statId}` ).textContent = String(rows.length || data.total_count || 0);
        return { name, rows, data, ok: true };
      } catch (error) {
        $( `#${statId}` ).textContent = "—";
        return { name, rows: [], error, ok: false };
      }
    }));
    const emailResult = results.find((item) => item.name === "emails");
    renderMiniEmails(emailResult?.rows || []);
    const firstError = results.find((item) => !item.ok)?.error;
    if (firstError) {
      setConnection(false, "Needs attention");
      showNotice(firstError.message + (firstError.status === 401 ? " Check your Cloudflare Access application and Full Access API secret." : ""));
    } else {
      setConnection(true, "Connected");
      showNotice("", "");
    }
  }

  function renderMiniEmails(rows) {
    const host = $("#overview-emails");
    host.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "mini-empty";
      empty.textContent = "No recent email records were returned.";
      host.appendChild(empty);
      return;
    }
    rows.slice(0, 8).forEach((row) => {
      const item = document.createElement("div");
      item.className = "mini-row";
      const main = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = row.subject || row.to?.[0] || row.id || "Email";
      const meta = document.createElement("span");
      meta.textContent = `${safeString(row.to)} · ${row.created_at ? formatDate(row.created_at) : safeString(row.id)}`;
      main.append(title, meta);
      const status = document.createElement("span");
      status.className = `status-badge ${(row.last_event || row.status || "").toLowerCase()}`;
      status.textContent = row.last_event || row.status || "sent";
      item.append(main, status);
      host.appendChild(item);
    });
  }

  function openCreateModal() {
    const config = resources[state.section];
    if (!config || !config.create) return;
    els.modalTitle.textContent = `Create ${config.title.replace(/s$/, "")}`;
    els.modalMethod.value = "POST";
    els.modalPath.value = config.path;
    els.modalJson.value = JSON.stringify(config.defaultBody || {}, null, 2);
    els.modal.hidden = false;
    els.modalJson.focus();
  }

  async function submitModal(event) {
    event.preventDefault();
    const method = els.modalMethod.value;
    const path = els.modalPath.value.trim();
    let body;
    if (["POST", "PATCH"].includes(method)) {
      try { body = els.modalJson.value.trim() ? JSON.parse(els.modalJson.value) : {}; }
      catch { showToast("The JSON body is invalid.", "error"); return; }
    }
    els.modal.hidden = true;
    showRequestPanel(path, method, body === undefined ? "" : JSON.stringify(body, null, 2));
    await runApiRequest(path, method, body);
  }

  async function submitComposer(event) {
    event.preventDefault();
    const method = els.requestMethod.value;
    const path = els.requestPath.value.trim();
    if (!path.startsWith("/")) { showToast("The API path must start with /.", "error"); return; }
    let body;
    if (["POST", "PATCH"].includes(method)) {
      try { body = els.requestBody.value.trim() ? JSON.parse(els.requestBody.value) : {}; }
      catch { showToast("The JSON body is invalid.", "error"); return; }
    }
    await runApiRequest(path, method, body);
  }

  els.nav.forEach((item) => item.addEventListener("click", () => setSection(item.dataset.section)));
  document.querySelectorAll("[data-jump]").forEach((button) => button.addEventListener("click", () => setSection(button.dataset.jump)));
  els.refresh.addEventListener("click", () => state.section === "overview" ? loadOverview() : loadResource());
  els.newButton.addEventListener("click", openCreateModal);
  $("#api-request-open").addEventListener("click", () => {
    const config = resources[state.section];
    showRequestPanel(config ? config.path : "/emails", "GET");
  });
  els.modalForm.addEventListener("submit", submitModal);
  els.requestForm.addEventListener("submit", submitComposer);
  $("#modal-close").addEventListener("click", () => { els.modal.hidden = true; });
  $("#modal-cancel").addEventListener("click", () => { els.modal.hidden = true; });
  $("#close-request").addEventListener("click", () => { els.requestPanel.hidden = true; });
  $("#close-detail").addEventListener("click", () => { els.detailPanel.hidden = true; els.resourcePanel.hidden = false; });
  els.mobileMenu.addEventListener("click", () => els.sidebar.classList.toggle("is-open"));
  els.tableBody.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-row-index]");
    if (!button) return;
    inspectRow(state.rows[Number(button.dataset.rowIndex)]);
  });
  els.filter.addEventListener("input", () => {
    const term = els.filter.value.trim().toLowerCase();
    const filtered = state.rows.filter((row) => JSON.stringify(row).toLowerCase().includes(term));
    renderTable(filtered);
  });
  els.pageSize.addEventListener("change", () => loadResource());
  els.previous.addEventListener("click", () => {
    if (!state.cursorStack.length) return;
    state.after = state.cursorStack.pop() || null;
    loadResource({ reset: false });
  });
  els.next.addEventListener("click", () => {
    const last = state.rows[state.rows.length - 1];
    if (!last?.id || !state.hasMore) return;
    state.cursorStack.push(state.after);
    state.after = last.id;
    loadResource({ reset: false });
  });

  const initial = window.location.hash.replace(/^#/, "");
  if (initial && resources[initial]) setSection(initial);
  else setSection("overview");
})();
