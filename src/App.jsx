import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import { BookmarksProvider } from "./context/BookmarksContext";
import { ToastProvider } from "./context/ToastContext";
import { AccountPromptProvider } from "./context/AccountPromptContext";
import ScrollToTop from "./components/ScrollToTop";
import AccountPrompt from "./components/AccountPrompt";
import ProtectedRoute from "./components/ProtectedRoute";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Dashboard from "./pages/Dashboard";
import Explore from "./pages/Explore";
import NewsDetails from "./pages/NewsDetails";
import Profile from "./pages/Profile";
import GlobalNews from "./pages/GlobalNews";
import Market from "./pages/Market";
import Categories from "./pages/Categories";
import CategoryNews from "./pages/CategoryNews";
import Countries from "./pages/Countries";
import Bookmarks from "./pages/Bookmarks";
import AIAssistant from "./pages/AIAssistant";
import Digest from "./pages/Digest";
import Settings from "./pages/Settings";
import About from "./pages/About";
import Contact from "./pages/Contact";

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BookmarksProvider>
          <ToastProvider>
            <AccountPromptProvider>
              <BrowserRouter>
                <ScrollToTop />
                <Routes>
                  <Route path="/" element={<Landing />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/signup" element={<Signup />} />
                  <Route path="/forgot-password" element={<ForgotPassword />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/explore" element={<Explore />} />
                  <Route path="/news" element={<GlobalNews />} />
                  <Route path="/news/:id" element={<NewsDetails />} />
                  <Route path="/market" element={<Market />} />
                  <Route path="/categories" element={<Categories />} />
                  <Route path="/categories/:id" element={<CategoryNews />} />
                  <Route path="/countries" element={<Countries />} />
                  <Route
                    path="/bookmarks"
                    element={
                      <ProtectedRoute>
                        <Bookmarks />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/ai-assistant" element={<AIAssistant />} />
                  <Route path="/digest" element={<Digest />} />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <Profile />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/settings"
                    element={
                      <ProtectedRoute>
                        <Settings />
                      </ProtectedRoute>
                    }
                  />
                </Routes>
                <AccountPrompt />
              </BrowserRouter>
            </AccountPromptProvider>
          </ToastProvider>
        </BookmarksProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
