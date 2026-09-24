import { Link } from "react-router-dom";
import Icon from "./Icon";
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
            <div className="footer__socials">
              <a href="#" className="btn-icon" aria-label="Twitter"><Icon name="twitter" /></a>
              <a href="#" className="btn-icon" aria-label="Github"><Icon name="github" /></a>
              <a href="#" className="btn-icon" aria-label="Linkedin"><Icon name="linkedin" /></a>
            </div>
          </div>

          <div className="footer__col">
            <h4>Product</h4>
            <ul>
              <li><a href="#features">Features</a></li>
              <li><a href="#how-it-works">How it works</a></li>
              <li><Link to="/dashboard">Dashboard</Link></li>
              <li><Link to="/ai-assistant">AI Assistant</Link></li>
            </ul>
          </div>

          <div className="footer__col">
            <h4>Explore</h4>
            <ul>
              <li><Link to="/news">Global News</Link></li>
              <li><Link to="/categories">Categories</Link></li>
              <li><Link to="/countries">Countries</Link></li>
              <li><Link to="/digest">Daily Digest</Link></li>
            </ul>
          </div>

          <div className="footer__col">
            <h4>Account</h4>
            <ul>
              <li><a href="#">Log in</a></li>
              <li><a href="#">Create account</a></li>
              <li><Link to="/settings">Settings</Link></li>
            </ul>
          </div>
        </div>

        <div className="footer__bottom">
          <span>© 2026 NextTech Daily. All rights reserved.</span>
          <div className="footer__bottom-links">
            <a href="#">Privacy</a>
            <a href="#">Terms</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
