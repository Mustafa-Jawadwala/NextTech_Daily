import { createContext, useContext, useEffect, useState } from "react";

const BOOKMARKS_KEY = "newsmind:bookmarks";
const BookmarksContext = createContext(null);

function readStored() {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARKS_KEY)) || [];
  } catch {
    return [];
  }
}

export function BookmarksProvider({ children }) {
  const [bookmarks, setBookmarks] = useState(readStored);

  useEffect(() => {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
  }, [bookmarks]);

  const has = (id) => bookmarks.includes(id);

  const toggle = (id) => {
    setBookmarks((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    );
  };

  return (
    <BookmarksContext.Provider value={{ bookmarks, has, toggle }}>
      {children}
    </BookmarksContext.Provider>
  );
}

export function useBookmarks() {
  const ctx = useContext(BookmarksContext);
  if (!ctx) throw new Error("useBookmarks must be used within a BookmarksProvider");
  return ctx;
}
