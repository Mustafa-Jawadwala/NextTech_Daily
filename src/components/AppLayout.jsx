import { useState } from "react";
import Sidebar from "./Sidebar";
import AppNavbar from "./AppNavbar";
import MobileTabBar from "./MobileTabBar";
import ChatWidget from "./ChatWidget";
import AppFooter from "./AppFooter";

export default function AppLayout({ title, subtitle, chatIntro, hideChatWidget = false, hideFooter = false, children }) {
  // Two independent sidebar states with distinct responsibilities:
  //  - isSidebarOpen: the mobile/tablet off-canvas drawer (<1024px).
  //  - isSidebarCollapsed: the desktop (>=1024px) hide/show of the persistent rail.
  // One hamburger drives both, branching on the current viewport so mobile
  // behavior is preserved exactly.
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const handleSidebarToggle = () => {
    const isDesktop =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches;
    if (isDesktop) {
      setIsSidebarCollapsed((v) => !v);
    } else {
      setIsSidebarOpen((v) => !v);
    }
  };

  return (
    <div className={`app-shell${isSidebarCollapsed ? " app-shell--sidebar-collapsed" : ""}`}>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <AppNavbar title={title} subtitle={subtitle} onSidebarToggle={handleSidebarToggle} />
      <div className="app-main">
        <div className="app-main__content">{children}</div>
        {!hideFooter && <AppFooter />}
      </div>
      {!hideChatWidget && <ChatWidget intro={chatIntro} />}
      <MobileTabBar onMenu={() => setIsSidebarOpen(true)} />
    </div>
  );
}
