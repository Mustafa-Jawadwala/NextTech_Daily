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

  return (
    <div className={`profile-dropdown ${isOpen ? "is-open" : ""}`} ref={ref}>
      <button
        className="profile-dropdown__trigger"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((v) => !v);
        }}
      >
        <img src="https://i.pravatar.cc/64?img=68" alt="" />
        <Icon name="chevron-down" />
      </button>
      <div className="profile-dropdown__menu">
        <div className="profile-dropdown__head">
          <img src="https://i.pravatar.cc/64?img=68" alt="" />
          <div>
            <b>Alex Morgan</b>
            <span>Free plan</span>
          </div>
        </div>
        <Link to="/profile" onClick={() => setIsOpen(false)}><Icon name="user" /> Profile</Link>
        <Link to="/settings" onClick={() => setIsOpen(false)}><Icon name="settings" /> Settings</Link>
        <Link to="/bookmarks" onClick={() => setIsOpen(false)}><Icon name="bookmark" /> Bookmarks</Link>
        <button className="danger"><Icon name="log-out" /> Log out</button>
      </div>
    </div>
  );
}
