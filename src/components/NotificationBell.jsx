import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";

/**
 * Notification bell in the app navbar.
 *
 * NextTech Daily does not (yet) generate notification messages — there is no
 * delivery or history backend, and the notification *preferences* the user
 * controls live in Settings. So this bell opens a small popover with an honest
 * empty state rather than pretending there are unread alerts. When a real
 * delivery/history feed exists, this is the natural place to render recent
 * items (with read/unread, loading and error states); until then we show the
 * empty state and a link to manage preferences. No fabricated notifications,
 * no fake unread badge.
 */
export default function NotificationBell() {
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
    <div className={`notif ${isOpen ? "is-open" : ""}`} ref={ref}>
      <button
        className="btn-icon"
        aria-label="Notifications"
        aria-expanded={isOpen}
        aria-haspopup="true"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((v) => !v);
        }}
      >
        <Icon name="bell" />
      </button>

      <div className="notif__panel" role="menu">
        <div className="notif__head">
          <b>Notifications</b>
          <Link to="/settings#notifications" className="notif__manage" onClick={() => setIsOpen(false)}>
            <Icon name="settings" /> Settings
          </Link>
        </div>

        <div className="notif__empty">
          <span className="notif__empty-icon" aria-hidden="true">
            <Icon name="bell" />
          </span>
          <p className="notif__empty-title">You're all caught up</p>
          <p className="notif__empty-desc">
            There are no notifications yet. Choose what you'd like to hear about in
            notification settings.
          </p>
        </div>

        <Link to="/settings#notifications" className="notif__viewall" onClick={() => setIsOpen(false)}>
          Manage preferences <Icon name="arrow-right" />
        </Link>
      </div>
    </div>
  );
}
