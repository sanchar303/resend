(() => {
  "use strict";

  const form = document.querySelector("#contact-form");
  const emailInput = document.querySelector("#email");
  const subjectInput = document.querySelector("#subject");
  const messageInput = document.querySelector("#message");
  const honeypotInput = document.querySelector("#website");
  const button = document.querySelector("#send-button");
  const buttonLabel = button.querySelector(".button-label");
  const status = document.querySelector("#form-status");
  const characterCount = document.querySelector("#character-count");
  const characterCountWrap = document.querySelector("#message-counter");

  const fields = [emailInput, subjectInput, messageInput];
  const errorElements = {
    email: document.querySelector("#email-error"),
    subject: document.querySelector("#subject-error"),
    message: document.querySelector("#message-error")
  };

  function setStatus(message, type = "") {
    status.textContent = message;
    status.className = `form-status${type ? ` ${type}` : ""}`;
    status.setAttribute("role", type === "error" ? "alert" : "status");
  }

  function validEmail(value) {
    return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
  }

  function setFieldError(input, message = "") {
    const field = input.closest(".field");
    const error = errorElements[input.name];
    const hasError = Boolean(message);

    field.classList.toggle("has-error", hasError);
    input.setAttribute("aria-invalid", String(hasError));
    if (error) error.textContent = message;
  }

  function clearFieldErrors() {
    fields.forEach((input) => setFieldError(input));
  }

  function setSending(sending) {
    button.disabled = sending;
    button.classList.toggle("is-loading", sending);
    buttonLabel.textContent = sending ? "Sending message…" : "Send message";
    form.setAttribute("aria-busy", String(sending));
    fields.forEach((input) => {
      input.disabled = sending;
    });
  }

  function updateCharacterCount() {
    const length = messageInput.value.length;
    characterCount.textContent = length.toLocaleString("en-US");
    characterCountWrap.classList.toggle("is-near-limit", length >= 5400 && length < 6000);
    characterCountWrap.classList.toggle("is-at-limit", length >= 6000);
  }

  emailInput.addEventListener("input", () => {
    setFieldError(emailInput);
    if (status.classList.contains("error")) setStatus("");
  });

  subjectInput.addEventListener("input", () => {
    setFieldError(subjectInput);
  });

  messageInput.addEventListener("input", () => {
    updateCharacterCount();
    setFieldError(messageInput);
    if (status.classList.contains("error")) setStatus("");
  });

  function validateForm(email, subject, message) {
    clearFieldErrors();

    if (!validEmail(email) || email.length > 254) {
      setFieldError(emailInput, "Enter a valid email address.");
      emailInput.focus();
      return false;
    }

    if (subject.length > 160 || /[\r\n]/.test(subject)) {
      setFieldError(subjectInput, "Keep the subject under 160 characters on one line.");
      subjectInput.focus();
      return false;
    }

    if (!message) {
      setFieldError(messageInput, "Write a message before sending.");
      messageInput.focus();
      return false;
    }

    if (message.length > 6000) {
      setFieldError(messageInput, "Keep your message under 6,000 characters.");
      messageInput.focus();
      return false;
    }

    return true;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;

    const email = emailInput.value.trim();
    const subject = subjectInput.value.trim();
    const message = messageInput.value.trim();

    if (!validateForm(email, subject, message)) return;

    setStatus("");
    setSending(true);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json"
        },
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
      fields.forEach((input) => setFieldError(input));
      updateCharacterCount();
      setStatus("Your message has been sent.", "success");
    } catch (error) {
      const messageText = error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.";
      setStatus(messageText, "error");
    } finally {
      setSending(false);
    }
  });

  updateCharacterCount();
})();
