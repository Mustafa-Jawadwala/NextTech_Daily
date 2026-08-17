import { useTheme } from "../context/ThemeContext";
import Icon from "./Icon";

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

  return (
    <button
      className={`theme-toggle ${isLight ? "is-light" : ""}`}
      onClick={toggleTheme}
      aria-label="Toggle dark and light mode"
      role="switch"
      aria-checked={isLight}
    >
      <span className="theme-toggle__icons">
        <Icon name="sun" />
        <Icon name="moon" />
      </span>
      <span className="theme-toggle__knob" />
    </button>
  );
}
