(() => {
  const form = document.querySelector("#contact-form");
  const emailInput = document.querySelector("#email");
  const subjectInput = document.querySelector("#subject");
  const messageInput = document.querySelector("#message");
  const honeypotInput = document.querySelector("#website");
  const button = document.querySelector("#send-button");
  const buttonLabel = button.querySelector(".button-label");
  const status = document.querySelector("#form-status");

  function setStatus(message, type = "") {
    status.textContent = message;
    status.className = `form-status${type ? ` ${type}` : ""}`;
  }

  function validEmail(value) {
    return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;

    const email = emailInput.value.trim();
    const subject = subjectInput.value.trim();
    const message = messageInput.value.trim();

    if (!validEmail(email)) {
      emailInput.focus();
      setStatus("Enter a valid email address.", "error");
      return;
    }
    if (!message) {
      messageInput.focus();
      setStatus("Write a message before sending.", "error");
      return;
    }
    if (message.length > 6000) {
      messageInput.focus();
      setStatus("Your message is too long.", "error");
      return;
    }

    button.disabled = true;
    button.classList.add("is-loading");
    buttonLabel.textContent = "Sending…";
    setStatus("");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          subject,
          message,
          website: honeypotInput.value
        })
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Your message could not be sent. Please try again.");
      }

      form.reset();
      setStatus("Your message has been sent.", "success");
    } catch (error) {
      setStatus(error.message || "Something went wrong. Please try again.", "error");
    } finally {
      button.disabled = false;
      button.classList.remove("is-loading");
      buttonLabel.textContent = "Send message";
    }
  });
})();
