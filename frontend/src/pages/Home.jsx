import { Link } from "react-router-dom";
import {
  MessageCircle,
  ShieldCheck,
  Users,
  ArrowRight,
  Info,
} from "lucide-react";
import "./Home.css";

const features = [
  [MessageCircle, "Instant text chat", "Get matched with a random stranger."],
  [Users, "Meet new people", "Hear different people and perspectives."],
  [ShieldCheck, "No account needed", "Start chatting without signing up."],
];

export default function Home() {
  return (
    <div className="lg-page">
      <header className="lg-top">
        <Link to="/" className="lg-brand" fontSize={24}>
          <div className="chat-trfav" aria-hidden="true">
              <img className="chat-trfav" src="/trfav.svg" alt="" />
            </div> AMC Strangers
        </Link>
        {/* <a href="#about" className="lg-glass lg-icon" aria-label="About">
          <Info size={20} />
        </a> */}
      </header>
      <div className="lg-center">
        <main className="lg-main">
          <section className="lg-glass lg-hero">
            <div className="chat-icon" aria-hidden="true">
              <img className="chat-icon" src="/favicon.svg" alt="" />
            </div>
            <h1>Meet someone new at AMC.</h1>
            <p className="lg-sub">No profile. Just pure campus vibes.</p>

            <div className="lg-actions">
              <Link to="/chat" className="lg-btn lg-start">
                Start chatting
              </Link>
              <Link
                to="/chat"
                className="lg-btn lg-arrow"
                aria-label="Start chatting"
              >
                <ArrowRight />
              </Link>
            </div>

            <ul className="lg-checks">
              <li> 100% anonymous</li>
              <li> Zero Data Saved</li>
              <li> AMC Exclusive</li>
            </ul>
            <p className="lg-legal">
              No history, no receipts. Everything is deleted after you leave the
              chat.
            </p>
          </section>

          {/* <section id="about" className="lg-features">
          <h2>Simple conversations</h2>
          {features.map(([Icon, title, text]) => (
            <article className="lg-glass lg-feature" key={title}>
              <Icon size={24} />
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </section> */}
        </main>
      </div>
      <footer className="lg-footer">
        © {new Date().getFullYear()} AMC Strangers. All rights reserved.
      </footer>
    </div>
  );
}
