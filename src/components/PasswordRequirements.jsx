import { validatePassword } from "../lib/authValidation";

/**
 * Live password-policy checklist shown beneath a password field on Signup and
 * Reset-password. It reads the SAME single-source rules as the submit-time
 * validator (src/lib/authValidation.js), so what the user sees and what the
 * form enforces can never disagree.
 *
 * Purely presentational: pass the current password string; before the user has
 * typed anything every rule renders in a neutral "to-do" state (not red), so an
 * untouched form doesn't look like it's erroring.
 */
export default function PasswordRequirements({ password = "", id }) {
  const { results } = validatePassword(password);
  const touched = password.length > 0;

  return (
    <ul className="password-requirements" id={id} aria-live="polite">
      {results.map((r) => {
        const state = !touched ? "idle" : r.ok ? "ok" : "pending";
        return (
          <li key={r.id} className={`password-requirements__item password-requirements__item--${state}`}>
            <span className="password-requirements__mark" aria-hidden="true">
              {r.ok ? "✓" : "○"}
            </span>
            <span className="password-requirements__label">{r.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
