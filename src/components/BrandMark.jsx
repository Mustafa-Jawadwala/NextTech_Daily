import logoMark from "../assets/brand/logo-mark.png";

/**
 * The official NextTech Daily brand mark (the "N" globe/news monogram).
 *
 * This is the single source of truth for the site's logo image — every place
 * that shows NextTech Daily's own branding (sidebar, footers, marketing navbar,
 * login) renders this component inside its existing `*__brand-mark` container,
 * followed by the "NextTech Daily" wordmark text. It intentionally replaces the
 * old placeholder Lucide "radio" glyph; no CSS-drawn or text-only mark.
 *
 * The image is decorative here (aria-hidden): the adjacent wordmark text is the
 * accessible label for the brand link, so screen readers don't announce it
 * twice.
 */
export default function BrandMark({ className = "" }) {
  return (
    <img
      src={logoMark}
      alt=""
      aria-hidden="true"
      className={className}
      width="192"
      height="192"
      draggable="false"
    />
  );
}
