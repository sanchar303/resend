(() => {
  "use strict";

  const messageView = document.querySelector("#message-view");
  const webhooksView = document.querySelector("#webhooks-view");
  const navLinks = [...document.querySelectorAll("[data-view-link]")];
  const endpointNode = document.querySelector("#webhook-endpoint");
  const copyButton = document.querySelector("#copy-endpoint-button");
  const copyStatus = document.querySelector("#webhook-copy-status");
  const managerCommand = document.querySelector("#manager-command");
  const copyManagerCommandButton = document.querySelector("#copy-manager-command");
  const statusPill = document.querySelector("#webhook-status-pill");
  const statusText = document.querySelector("#webhook-status-text");

  if (!messageView || !webhooksView) return;

  const endpoint = `${window.location.origin}/api/webhooks/resend`;
  endpointNode.textContent = endpoint;

  function setView(view, updateHash = true) {
    const isWebhooks = view === "webhooks";
    messageView.hidden = isWebhooks;
    webhooksView.hidden = !isWebhooks;

    navLinks.forEach((link) => {
      const active = link.dataset.viewLink === (isWebhooks ? "webhooks" : "message");
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    if (updateHash) {
      const targetHash = isWebhooks ? "#webhooks" : "#message";
      if (window.location.hash !== targetHash) history.replaceState(null, "", targetHash);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
    if (isWebhooks) refreshStatus();
  }

  navLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      setView(link.dataset.viewLink);
    });
  });

  window.addEventListener("hashchange", () => {
    setView(window.location.hash === "#webhooks" ? "webhooks" : "message", false);
  });

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(endpoint);
      copyStatus.textContent = "Endpoint copied.";
      copyButton.querySelector("span").textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(endpointNode);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copyStatus.textContent = "Select and copy the endpoint above.";
    }
    window.setTimeout(() => {
      copyButton.querySelector("span").textContent = "Copy";
    }, 1800);
  });

  if (copyManagerCommandButton && managerCommand) {
    copyManagerCommandButton.addEventListener("click", async () => {
      const command = managerCommand.textContent.trim();
      try {
        await navigator.clipboard.writeText(command);
        copyManagerCommandButton.textContent = "Copied";
        copyStatus.textContent = "PowerShell command copied.";
      } catch {
        copyStatus.textContent = "Select the command above and copy it manually.";
      }
      window.setTimeout(() => {
        copyManagerCommandButton.textContent = "Copy";
      }, 1800);
    });
  }

  async function refreshStatus() {
    statusPill.className = "status-pill status-pending";
    statusPill.textContent = "Checking";
    statusText.textContent = "Checking whether the signing secret is configured.";

    try {
      const response = await fetch("/api/webhooks/status", {
        headers: { accept: "application/json" },
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error("Unable to check receiver configuration.");

      if (result.configured) {
        statusPill.className = "status-pill status-ready";
        statusPill.textContent = "Configured";
        statusText.textContent = "The receiver has a signing secret and can verify Resend webhook deliveries.";
      } else {
        statusPill.className = "status-pill status-pending";
        statusPill.textContent = "Setup required";
        statusText.textContent = "Add RESEND_WEBHOOK_SECRET in Cloudflare Pages after creating the webhook in Resend.";
      }
    } catch {
      statusPill.className = "status-pill status-error";
      statusPill.textContent = "Unavailable";
      statusText.textContent = "The receiver status could not be checked. The deployment may still be updating.";
    }
  }

  setView(window.location.hash === "#webhooks" ? "webhooks" : "message", false);
})();
