import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { BookmarksProvider } from "./context/BookmarksContext";
import { ToastProvider } from "./context/ToastContext";
import Landing from "./pages/Landing";
import Dashboard from "./pages/Dashboard";
import NewsDetails from "./pages/NewsDetails";
import Profile from "./pages/Profile";

export default function App() {
  return (
    <ThemeProvider>
      <BookmarksProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/news/:id" element={<NewsDetails />} />
              <Route path="/profile" element={<Profile />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </BookmarksProvider>
    </ThemeProvider>
  );
}
