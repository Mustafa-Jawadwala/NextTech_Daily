import CategoryFeedView from "../components/CategoryFeedView";
import { TECH_AI_CATEGORIES } from "../lib/categoryFeed";

const CHAT_INTRO = [
  { from: "ai", text: "Want the story behind a headline? Open any article and I can explain it simply." },
];

/**
 * Tech & AI News (route /news). The country selector is gone: this is one
 * focused feed of the two EXISTING stored categories, "ai" and "tech" —
 * queried server-side, never re-classified in the UI.
 */
export default function GlobalNews() {
  return (
    <CategoryFeedView
      categories={TECH_AI_CATEGORIES}
      eyebrow="Technology & AI"
      title="Tech & AI News"
      subtitle="Technology and artificial intelligence news from around the world."
      layoutTitle="Tech & AI News"
      layoutSubtitle="Technology and artificial intelligence"
      chatIntro={CHAT_INTRO}
    />
  );
}
