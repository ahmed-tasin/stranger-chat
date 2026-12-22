import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { io } from "socket.io-client";
import "./Home.css";

const BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(
  /\/$/,
  ""
);

export default function Home() {
  const [online, setOnline] = useState(null);

  useEffect(() => {
    const presenceSocket = io(`${BASE_URL}/presence`, {
      transports: ["websocket", "polling"],
    });

    presenceSocket.on("online-count", (count) => {
      if (typeof count === "number") {
        setOnline(count);
      }
    });

    return () => {
      presenceSocket.disconnect();
    };
  }, []);

  return (
    <div className="lg-page">
      <header className="lg-top">
        <Link to="/" className="lg-brand">
          <img className="chat-trfav" src="/trfav.svg" alt="" />
          AMC Strangers
        </Link>
      </header>

      <div className="lg-center">
        <main className="lg-main">
          <section className="lg-glass lg-hero">
            <img className="chat-icon" src="/favicon.svg" alt="" />
            <h1>Meet someone new at AMC.</h1>
            <p className="lg-sub">No profile. Just pure campus vibes.</p>

            <div className="lg-online">
              <span className="lg-online-count">
                <i className="lg-online-dot" aria-hidden="true" />
                {online !== null ? online.toLocaleString("en-US") : "—"}
              </span>
              <span className="lg-online-label">strangers online now</span>
            </div>

            <div className="lg-actions">
              <Link to="/chat" className="lg-btn lg-start">
                Start chatting
              </Link>
              <Link to="/chat" className="lg-btn lg-arrow" aria-label="Start chatting">
                <ArrowRight />
              </Link>
            </div>

            <ul className="lg-checks">
              <li>No profile</li>
              <li>Temporary chats</li>
              <li>18+ only</li>
            </ul>
            <p className="lg-legal">
              A chat is deleted after you both leave it. Only a reported chat is
              kept, for safety review.
            </p>
          </section>
        </main>
      </div>

      <footer className="lg-footer">
        © {new Date().getFullYear()} AMC Strangers. All rights reserved.
      </footer>
    </div>
  );
}