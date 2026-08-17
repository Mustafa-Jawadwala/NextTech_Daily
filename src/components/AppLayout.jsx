import { useState } from "react";
import Sidebar from "./Sidebar";
import AppNavbar from "./AppNavbar";
import ChatWidget from "./ChatWidget";

export default function AppLayout({ title, subtitle, chatIntro, children }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  return (
    <>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <AppNavbar title={title} subtitle={subtitle} onSidebarToggle={() => setIsSidebarOpen((v) => !v)} />
      <div className="app-main">{children}</div>
      <ChatWidget intro={chatIntro} />
    </>
  );
}
