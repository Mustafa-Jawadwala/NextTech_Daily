import { Link } from "react-router-dom";
import BrandMark from "./BrandMark";

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer__top">
          <div className="footer__brand-col">
            <Link to="/" className="navbar__brand">
              <span className="navbar__brand-mark"><BrandMark className="brand-mark__img" /></span>
              Next<span>Tech</span> Daily
            </Link>
            <p>Global news, distilled by AI — summarized, simplified, and explained in seconds.</p>
          </div>

          <div className="footer__col">
            <h4>Product</h4>
            <ul>
              <li><a href="#features">Features</a></li>
              <li><Link to="/#how-it-works">How it works</Link></li>
              <li><Link to="/dashboard">Dashboard</Link></li>
              <li><Link to="/ai-assistant">AI Assistant</Link></li>
            </ul>
          </div>

          <div className="footer__col">
            <h4>Explore</h4>
            <ul>
              <li><Link to="/news">Tech & AI News</Link></li>
              <li><Link to="/categories">Categories</Link></li>
              <li><Link to="/digest">Daily Digest</Link></li>
            </ul>
          </div>

          <div className="footer__col">
            <h4>Company</h4>
            <ul>
              <li><Link to="/about">About</Link></li>
              <li><Link to="/contact">Contact</Link></li>
            </ul>
          </div>

          <div className="footer__col">
            <h4>Account</h4>
            <ul>
              <li><Link to="/login">Log in</Link></li>
              <li><Link to="/signup">Create account</Link></li>
              <li><Link to="/settings">Settings</Link></li>
            </ul>
          </div>
        </div>

        <div className="footer__bottom">
          <span>© 2026 NextTech Daily. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}
