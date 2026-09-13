import { useTheme } from "../context/ThemeContext";
import Icon from "./Icon";

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

  return (
    <button
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      role="switch"
      aria-checked={isLight}
    >
      <Icon name={isLight ? "sun" : "moon"} />
    </button>
  );
}
