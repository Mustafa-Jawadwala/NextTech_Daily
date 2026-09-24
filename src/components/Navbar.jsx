import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";
import BrandMark from "./BrandMark";
import ThemeToggle from "./ThemeToggle";

export default function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const closeMobile = () => setIsMobileOpen(false);

  return (
    <header className={`navbar ${isScrolled ? "is-scrolled" : ""}`}>
      <div className="navbar__inner">
        <Link to="/" className="navbar__brand">
          <span className="navbar__brand-mark">
            <BrandMark className="brand-mark__img" />
          </span>
          Next<span>Tech</span> Daily
        </Link>

        <nav>
          <ul className="navbar__links">
            <li><a href="#features">Features</a></li>
            <li><a href="#how-it-works">How it works</a></li>
            <li><a href="#preview">Preview</a></li>
          </ul>
        </nav>

        <div className="navbar__actions">
          <ThemeToggle />
          <a href="#" className="btn btn-text">Log in</a>
          <Link to="/dashboard" className="btn btn-primary btn-sm">
            Try it free <Icon name="arrow-right" />
          </Link>
          <button
            className="navbar__menu-btn"
            aria-label="Open menu"
            aria-expanded={isMobileOpen}
            onClick={() => setIsMobileOpen((v) => !v)}
          >
            <Icon name={isMobileOpen ? "x" : "menu"} />
          </button>
        </div>
      </div>

      <div className={`navbar__mobile ${isMobileOpen ? "is-open" : ""}`}>
        <a href="#features" onClick={closeMobile}>Features</a>
        <a href="#how-it-works" onClick={closeMobile}>How it works</a>
        <a href="#preview" onClick={closeMobile}>Preview</a>
        <a href="#" onClick={closeMobile}>Log in</a>
        <Link to="/dashboard" className="btn btn-primary" onClick={closeMobile}>
          Try it free
        </Link>
      </div>
    </header>
  );
}
