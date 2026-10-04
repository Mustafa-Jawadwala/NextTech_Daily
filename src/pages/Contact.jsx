import { useEffect, useState } from "react";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";

/**
 * Contact — professional, interaction-first contact page.
 *
 * There is no backend contact service, so every path is truthful: the
 * channel cards and the form open Gmail's web compose window in a new
 * tab, pre-filled. We never claim a message was "sent" from this page,
 * and we never invent response times, office locations, or support hours.
 */

const GENERAL_EMAIL = "contact@nexttechdaily.dpdns.org";
const FEEDBACK_EMAIL = "feedback@nexttechdaily.dpdns.org";

const CHANNELS = [
  {
    icon: "mail",
    label: "General contact",
    email: GENERAL_EMAIL,
    desc: "Questions, collaboration, or anything that doesn't fit the feedback channel.",
    action: "Email us",
  },
  {
    icon: "message-square",
    label: "Feedback & reports",
    email: FEEDBACK_EMAIL,
    desc: "Feedback, feature suggestions, bug reports, incorrect articles, source suggestions, and market feedback.",
    action: "Send feedback",
  },
];

const TOPICS = [
  { key: "feedback", label: "General feedback", subject: "NextTechDaily feedback" },
  { key: "feature", label: "Feature suggestion", subject: "Feature suggestion" },
  { key: "bug", label: "Bug report", subject: "Bug report" },
  { key: "article", label: "Incorrect article", subject: "Incorrect article report" },
  { key: "source", label: "Source suggestion", subject: "Source suggestion" },
  { key: "market", label: "Market feedback", subject: "Market feedback" },
  { key: "other", label: "Something else", subject: "" },
];

const STEPS = [
  "Fill in the form",
  "Gmail opens in a new tab with the message prepared",
  "You press send — nothing is submitted from this page",
];

// Gmail web compose URL (always opens the Gmail website, never the OS
// mail handler). URLSearchParams handles all encoding.
const gmailCompose = (to, subject, body) => {
  const params = new URLSearchParams({ view: "cm", fs: "1", to });
  if (subject) params.set("su", subject);
  if (body) params.set("body", body);
  return `https://mail.google.com/mail/?${params.toString()}`;
};

export default function Contact() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [topic, setTopic] = useState(null);
  const [errors, setErrors] = useState({});
  const [prepared, setPrepared] = useState(false);

  // Subtle reveal-on-scroll (progressive — content visible without JS).
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const els = document.querySelectorAll(".cx-reveal");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-revealed");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.15 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const clearError = (field) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  // Topic chips: preset the subject without clobbering anything the
  // user typed themselves. "Something else" clears a preset subject.
  const selectTopic = (t) => {
    setPrepared(false);
    setTopic((prev) => (prev === t.key ? null : t.key));
    setSubject((prev) => {
      const isPreset = TOPICS.some((x) => x.subject && x.subject === prev.trim());
      if (t.subject === "") return isPreset ? "" : prev;
      return !prev.trim() || isPreset ? t.subject : prev;
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setPrepared(false);

    const next = {};
    if (name.trim().length < 2) next.name = "Please enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = "Please enter a valid email address so we can reply.";
    }
    if (message.trim().length < 5) next.message = "Please enter a short message.";
    setErrors(next);

    const firstInvalid = ["name", "email", "message"].find((k) => next[k]);
    if (firstInvalid) {
      document.getElementById(`cx-${firstInvalid}`)?.focus();
      return;
    }

    // Truthful flow: open Gmail web compose in a new tab, pre-filled.
    const finalSubject = subject.trim() || "NextTechDaily feedback";
    const body = `From: ${name.trim()} <${email.trim()}>\n\n${message.trim()}`;
    window.open(
      gmailCompose(FEEDBACK_EMAIL, finalSubject, body),
      "_blank",
      "noopener,noreferrer"
    );
    setPrepared(true);
  };

  return (
    <AppLayout title="Contact" subtitle="Get in touch" hideChatWidget>
    <div className="contact-page">
      <main>
        {/* ===== Header — asymmetric grid on desktop, stacked on mobile.
             No cx-reveal here: above-the-fold content must never depend
             on scroll JS to become visible. ===== */}
        <section className="cx-head">
          <div className="container">
            <div className="cx-head__grid">

              <div className="cx-head__intro">
                <span className="cx-kicker">Contact NextTechDaily</span>
                <h1>Have something to tell us?</h1>
                <p className="cx-head__lede">
                  Whether you found something that needs checking or have an
                  idea to share, here are the right ways to reach us — or use
                  the form below to write it all at once.
                </p>
                <a className="cx-head__hint" href="#feedback">
                  Or use the feedback form <Icon name="arrow-down" />
                </a>
              </div>

              <div className="cx-head__side">
                <div className="cx-channels">
                  {CHANNELS.map((c) => (
                    <a
                      className="cx-channel"
                      key={c.email}
                      href={gmailCompose(c.email)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="cx-channel__icon">
                        <Icon name={c.icon} />
                      </span>
                      <span className="cx-channel__body">
                        <span className="cx-channel__label">{c.label}</span>
                        <span className="cx-channel__email">{c.email}</span>
                        <span className="cx-channel__desc">{c.desc}</span>
                        <span className="cx-channel__action">
                          {c.action} <Icon name="arrow-right" />
                        </span>
                      </span>
                    </a>
                  ))}
                </div>
                <p className="cx-channels__note">
                  Both channels open Gmail in a new tab —
                  NextTechDaily currently handles all contact through email.
                </p>
              </div>

            </div>
          </div>
        </section>

        {/* ===== Feedback form ===== */}
        <section id="feedback" className="cx-section cx-reveal">
          <div className="container">
            <div className="cx-form-grid">
              <div className="cx-rail">
                <span className="cx-kicker">Feedback</span>
                <h2>Send feedback</h2>
                <p>
                  Tell us what you found, what could be better, or what we
                  should look into.
                </p>
                <ol className="cx-steps">
                  {STEPS.map((s, i) => (
                    <li key={s}>
                      <span className="cx-steps__num">{i + 1}</span>
                      <span>{s}</span>
                    </li>
                  ))}
                </ol>
                <p className="cx-rail__fine">
                  NextTechDaily currently handles contact through email.
                  Submitting this form opens Gmail in a new tab with the
                  message prepared for you.
                </p>
              </div>

              <form className="cx-form" onSubmit={handleSubmit} noValidate>
                <fieldset className="cx-topics">
                  <legend>
                    What's this about?{" "}
                    <span className="cx-topics__optional">(optional)</span>
                  </legend>
                  <div className="cx-topics__row">
                    {TOPICS.map((t) => (
                      <button
                        type="button"
                        key={t.key}
                        className={`cx-topic${
                          topic === t.key ? " is-selected" : ""
                        }`}
                        aria-pressed={topic === t.key}
                        onClick={() => selectTopic(t)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <div className="cx-form__row">
                  <div className={`cx-field${errors.name ? " has-error" : ""}`}>
                    <label className="cx-field__label" htmlFor="cx-name">
                      Name
                    </label>
                    <input
                      className="cx-input"
                      id="cx-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      placeholder="Your name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearError("name");
                      }}
                      aria-required="true"
                      aria-invalid={!!errors.name}
                      aria-describedby={errors.name ? "cx-name-error" : undefined}
                    />
                    {errors.name && (
                      <p className="cx-field__error" id="cx-name-error" role="alert">
                        <Icon name="alert-circle" /> {errors.name}
                      </p>
                    )}
                  </div>

                  <div className={`cx-field${errors.email ? " has-error" : ""}`}>
                    <label className="cx-field__label" htmlFor="cx-email">
                      Email
                    </label>
                    <input
                      className="cx-input"
                      id="cx-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearError("email");
                      }}
                      aria-required="true"
                      aria-invalid={!!errors.email}
                      aria-describedby={errors.email ? "cx-email-error" : undefined}
                    />
                    {errors.email && (
                      <p className="cx-field__error" id="cx-email-error" role="alert">
                        <Icon name="alert-circle" /> {errors.email}
                      </p>
                    )}
                  </div>
                </div>

                <div className="cx-field">
                  <label className="cx-field__label" htmlFor="cx-subject">
                    Subject <span className="cx-field__optional">(optional)</span>
                  </label>
                  <input
                    className="cx-input"
                    id="cx-subject"
                    name="subject"
                    type="text"
                    placeholder="Short summary — or leave it to us"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                </div>

                <div className={`cx-field${errors.message ? " has-error" : ""}`}>
                  <label className="cx-field__label" htmlFor="cx-message">
                    Message
                  </label>
                  <textarea
                    className="cx-input"
                    id="cx-message"
                    name="message"
                    rows={6}
                    placeholder="Write your message…"
                    value={message}
                    onChange={(e) => {
                      setMessage(e.target.value);
                      clearError("message");
                    }}
                    aria-required="true"
                    aria-invalid={!!errors.message}
                    aria-describedby={errors.message ? "cx-message-error" : undefined}
                  />
                  {errors.message && (
                    <p className="cx-field__error" id="cx-message-error" role="alert">
                      <Icon name="alert-circle" /> {errors.message}
                    </p>
                  )}
                </div>

                <button type="submit" className="btn btn-primary btn-block btn-lg">
                  <Icon name="mail" /> Open Gmail
                </button>

                {prepared && (
                  <div className="cx-prepared" role="status">
                    <Icon name="mail" />
                    <p>
                      Gmail should now be open in a new tab with the message ready
                      to send. If nothing opened, email us directly at{" "}
                      <a
                        href={gmailCompose(FEEDBACK_EMAIL)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {FEEDBACK_EMAIL}
                      </a>.
                    </p>
                  </div>
                )}

                <p className="cx-form__fine">
                  You'll review and send the message from Gmail.
                </p>
              </form>
            </div>
          </div>
        </section>
      </main>
    </div>
    </AppLayout>
  );
}