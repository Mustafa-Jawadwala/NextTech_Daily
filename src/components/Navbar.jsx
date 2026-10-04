import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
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
            <li><NavLink to="/" end>Home</NavLink></li>
            <li><Link to="/#how-it-works">How it works</Link></li>
            <li><Link to="/#preview">Preview</Link></li>
            <li><NavLink to="/about">About</NavLink></li>
            <li><NavLink to="/contact">Contact</NavLink></li>
          </ul>
        </nav>

        <div className="navbar__actions">
          <ThemeToggle />
          <Link to="/login" className="btn btn-text">Log in</Link>
          <Link to="/signup" className="btn btn-primary btn-sm">
            Create account <Icon name="arrow-right" />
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
        <NavLink to="/" end onClick={closeMobile}>Home</NavLink>
        <Link to="/#how-it-works" onClick={closeMobile}>How it works</Link>
        <Link to="/#preview" onClick={closeMobile}>Preview</Link>
        <NavLink to="/about" onClick={closeMobile}>About</NavLink>
        <NavLink to="/contact" onClick={closeMobile}>Contact</NavLink>
        <Link to="/login" onClick={closeMobile}>Log in</Link>
        <Link to="/signup" className="btn btn-primary" onClick={closeMobile}>
          Create account
        </Link>
      </div>
    </header>
  );
}