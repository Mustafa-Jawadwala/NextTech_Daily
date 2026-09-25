import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { BookmarksProvider } from "./context/BookmarksContext";
import { ToastProvider } from "./context/ToastContext";
import { AccountPromptProvider } from "./context/AccountPromptContext";
import ScrollToTop from "./components/ScrollToTop";
import AccountPrompt from "./components/AccountPrompt";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Explore from "./pages/Explore";
import NewsDetails from "./pages/NewsDetails";
import Profile from "./pages/Profile";
import GlobalNews from "./pages/GlobalNews";
import Market from "./pages/Market";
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
          <AccountPromptProvider>
            <BrowserRouter>
              <ScrollToTop />
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<Login />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/explore" element={<Explore />} />
                <Route path="/news" element={<GlobalNews />} />
                <Route path="/news/:id" element={<NewsDetails />} />
                <Route path="/market" element={<Market />} />
                <Route path="/categories" element={<Categories />} />
                <Route path="/countries" element={<Countries />} />
                <Route path="/bookmarks" element={<Bookmarks />} />
                <Route path="/ai-assistant" element={<AIAssistant />} />
                <Route path="/digest" element={<Digest />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/settings" element={<Settings />} />
              </Routes>
              <AccountPrompt />
            </BrowserRouter>
          </AccountPromptProvider>
        </ToastProvider>
      </BookmarksProvider>
    </ThemeProvider>
  );
}
