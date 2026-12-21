
import { useState } from "react";
import {
  Routes,
  Route,
  Link,
  useNavigate
} from "react-router-dom";

import {
  MessageCircle,
  ShieldCheck,
  Users,
  ArrowRight,
  Sparkles,
  Menu,
  X
} from "lucide-react";

import Chat from "./pages/Chat";

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <nav className="navbar">
      <Link to="/" className="brand">
        <MessageCircle size={27} />
        <span>
          Stranger<span className="brand-highlight">Chat</span>
        </span>
      </Link>

      <button
        className="menu-toggle"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Toggle navigation"
      >
        {menuOpen ? <X /> : <Menu />}
      </button>

      <div className={`nav-links ${menuOpen ? "show" : ""}`}>
        <Link to="/" onClick={() => setMenuOpen(false)}>Home</Link>
        <a href="#about" onClick={() => setMenuOpen(false)}>About</a>

        <Link
          to="/chat"
          className="nav-button"
          onClick={() => setMenuOpen(false)}
        >
          Start Chat <ArrowRight size={16} />
        </Link>
      </div>
    </nav>
  );
}

function Home() {
  const navigate = useNavigate();

  return (
    <main>
      <section className="hero">
        <div className="hero-content">
          <div className="hero-badge">
            <Sparkles size={15} />
            Meet someone new today
          </div>

          <h1>
            Talk to strangers.
            <br />
            <span>Discover new connections.</span>
          </h1>

          <p>
            Connect with random people around the world.
            No complicated registration. Just start a conversation
            and discover someone new.
          </p>

          <button
            className="primary-button"
            onClick={() => navigate("/chat")}
          >
            Start Chatting <ArrowRight size={19} />
          </button>

          <div className="hero-note">
            <ShieldCheck size={17} />
            Free to use · Optional account · Text chat
          </div>
        </div>

        <div className="hero-visual">
          <div className="chat-card">
            <div className="chat-card-header">
              <span className="online-dot" />
              Random connection
            </div>

            <div className="chat-message received">
              Hey! How are you?
            </div>

            <div className="chat-message sent">
              I'm good! Nice to meet you.
            </div>

            <div className="chat-message received">
              Nice to meet you too!
            </div>

            <div className="chat-card-footer">
              <span>Type a message...</span>
              <MessageCircle size={19} />
            </div>
          </div>
        </div>
      </section>

      <section className="features" id="about">
        <div className="section-heading">
          <span>WHY STRANGER CHAT?</span>
          <h2>Simple conversations. New possibilities.</h2>
        </div>

        <div className="feature-grid">
          <div className="feature-card">
            <MessageCircle size={27} />
            <h3>Instant Text Chat</h3>
            <p>Start a conversation with a randomly matched stranger.</p>
          </div>

          <div className="feature-card">
            <Users size={27} />
            <h3>Meet New People</h3>
            <p>Discover different people and perspectives.</p>
          </div>

          <div className="feature-card">
            <ShieldCheck size={27} />
            <h3>Privacy First</h3>
            <p>Start chatting without creating a permanent account.</p>
          </div>
        </div>
      </section>
    </main>
  );
}

function NotFound() {
  return (
    <main className="chat-page">
      <div className="chat-welcome">
        <h1>404 - Page Not Found</h1>
        <Link to="/" className="back-link">Return Home</Link>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <div className="app">
      <Routes>
        <Route
          path="/"
          element={
            <>
              <Navbar />
              <Home />
              <footer className="footer">
                © {new Date().getFullYear()} StrangerChat.
                All rights reserved.
              </footer>
            </>
          }
        />

        <Route path="/chat" element={<Chat />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}
