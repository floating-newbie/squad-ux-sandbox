(() => {
  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  const toggle = document.querySelector(".nav-toggle");
  const nav = document.getElementById("primary-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });

    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Ensure anchor links (e.g. "Contact the Team", "Contact") always scroll into view
  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener("click", (event) => {
      const targetId = anchor.getAttribute("href");
      if (!targetId || targetId === "#") return;
      const target = document.querySelector(targetId);
      if (target) {
        event.preventDefault();
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        if (targetId === "#contact") {
          const nameInput = document.getElementById("name");
          if (nameInput) nameInput.focus({ preventScroll: true });
        }
      }
    });
  });

  const form = document.getElementById("contact-form");
  const submitBtn = document.getElementById("contact-submit");
  const status = document.getElementById("form-status");
  const nameEl = document.getElementById("name");
  const emailEl = document.getElementById("email");
  const messageEl = document.getElementById("message");

  function handleContactSubmit(event) {
    if (event) event.preventDefault();
    if (!status || !nameEl || !emailEl || !messageEl) return;

    const name = nameEl.value.trim();
    const email = emailEl.value.trim();
    const message = messageEl.value.trim();

    if (!name || !email || !message) {
      status.textContent = "Please fill in your name, email, and message.";
      status.className = "form-status err";
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      status.textContent = "Please enter a valid email address.";
      status.className = "form-status err";
      return;
    }

    const subject = encodeURIComponent(`MEGA Code inquiry from ${name}`);
    const body = encodeURIComponent(`From: ${name} (${email})\n\n${message}`);
    const mailtoHref = `mailto:hello@megacode.dev?subject=${subject}&body=${body}`;

    status.className = "form-status ok";
    status.textContent = `Thanks, ${name}! Your message is ready. `;

    const mailLink = document.createElement("a");
    mailLink.href = mailtoHref;
    mailLink.textContent = "Open in email app →";
    mailLink.style.textDecoration = "underline";
    status.appendChild(mailLink);

    if (form) form.reset();
  }

  if (form) {
    form.addEventListener("submit", handleContactSubmit);
  }
  if (submitBtn) {
    submitBtn.addEventListener("click", handleContactSubmit);
  }
})();
