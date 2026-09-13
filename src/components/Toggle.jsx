/** Generic pill toggle switch — local state only, no persistence beyond the parent. */
export default function Toggle({ checked, onChange, label }) {
  return (
    <button
      className={`toggle-switch ${checked ? "is-on" : ""}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-switch__knob" />
    </button>
  );
}
