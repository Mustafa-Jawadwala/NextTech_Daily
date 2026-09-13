import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { BookmarksProvider } from "./context/BookmarksContext";
import { ToastProvider } from "./context/ToastContext";
import ScrollToTop from "./components/ScrollToTop";
import Landing from "./pages/Landing";
import Dashboard from "./pages/Dashboard";
import NewsDetails from "./pages/NewsDetails";
import Profile from "./pages/Profile";
import GlobalNews from "./pages/GlobalNews";
import Categories from "./pages/Categories";
import Countries from "./pages/Countries";
import Bookmarks from "./pages/Bookmarks";
import AIAssistant from "./pages/AIAssistant";
import Digest from "./pages/Digest";
import Settings from "./pages/Settings";

export default function App() {
  return (
    <ThemeProvider>
      <BookmarksProvider>
        <ToastProvider>
          <BrowserRouter>
            <ScrollToTop />
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/news" element={<GlobalNews />} />
              <Route path="/news/:id" element={<NewsDetails />} />
              <Route path="/categories" element={<Categories />} />
              <Route path="/countries" element={<Countries />} />
              <Route path="/bookmarks" element={<Bookmarks />} />
              <Route path="/ai-assistant" element={<AIAssistant />} />
              <Route path="/digest" element={<Digest />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </BookmarksProvider>
    </ThemeProvider>
  );
}
