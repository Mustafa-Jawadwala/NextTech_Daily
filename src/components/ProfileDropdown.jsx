import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";

export default function ProfileDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setIsOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Anonymous state only — there is no real authentication backend yet, so we
  // deliberately do NOT render a signed-in user, avatar, plan, or logout.
  // Sign in routes to the (real UI, no fake auth) /login page. Structured so a
  // real authenticated menu can replace this once auth exists.
  return (
    <div className={`profile-dropdown ${isOpen ? "is-open" : ""}`} ref={ref}>
      <Link to="/login" className="btn btn-ghost btn-sm profile-dropdown__signin">
        <Icon name="user" /> Sign in
      </Link>
      <button
        className="profile-dropdown__trigger"
        aria-label="Account menu"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((v) => !v);
        }}
      >
        <Icon name="chevron-down" />
      </button>
      <div className="profile-dropdown__menu">
        <div className="profile-dropdown__head">
          <b>Your account</b>
          <span>Sign in for personal features</span>
        </div>
        <Link to="/login" onClick={() => setIsOpen(false)}><Icon name="user" /> Sign in</Link>
        <Link to="/login" onClick={() => setIsOpen(false)}><Icon name="user-plus" /> Create account</Link>
        <Link to="/dashboard" onClick={() => setIsOpen(false)}><Icon name="book-open" /> Continue browsing</Link>
      </div>
    </div>
  );
}
