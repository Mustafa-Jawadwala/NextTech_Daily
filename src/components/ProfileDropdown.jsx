import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "./Icon";
import { useAuth } from "../context/AuthContext";
import { displayNameFromUser } from "../lib/userDisplay";

export default function ProfileDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const { user, signOut } = useAuth();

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

  const handleLogout = async () => {
    setIsOpen(false);
    // Clear the Supabase session, then land on the public home. Bookmarks and
    // other in-memory account state clear via AuthContext's onAuthStateChange.
    await signOut();
    navigate("/", { replace: true });
  };

  // ---- Signed-in menu ----
  if (user) {
    const name = displayNameFromUser(user);
    return (
      <div className={`profile-dropdown ${isOpen ? "is-open" : ""}`} ref={ref}>
        <button
          className="profile-dropdown__trigger profile-dropdown__trigger--user"
          aria-label="Account menu"
          aria-expanded={isOpen}
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen((v) => !v);
          }}
        >
          <Icon name="user" />
          <Icon name="chevron-down" />
        </button>
        <div className="profile-dropdown__menu">
          <div className="profile-dropdown__head">
            <b>{name}</b>
            {user.email && <span>{user.email}</span>}
          </div>
          <Link to="/profile" onClick={() => setIsOpen(false)}><Icon name="user" /> Profile</Link>
          <Link to="/bookmarks" onClick={() => setIsOpen(false)}><Icon name="bookmark" /> Saved stories</Link>
          <Link to="/settings" onClick={() => setIsOpen(false)}><Icon name="settings" /> Settings</Link>
          <button type="button" className="profile-dropdown__logout" onClick={handleLogout}>
            <Icon name="log-out" /> Log out
          </button>
        </div>
      </div>
    );
  }

  // ---- Logged-out menu ----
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
        <Link to="/signup" onClick={() => setIsOpen(false)}><Icon name="user-plus" /> Create account</Link>
        <Link to="/dashboard" onClick={() => setIsOpen(false)}><Icon name="book-open" /> Continue browsing</Link>
      </div>
    </div>
  );
}
