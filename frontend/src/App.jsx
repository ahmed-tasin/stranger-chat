import { Routes, Route, Link } from "react-router-dom";

import Home from "./pages/Home";
import Chat from "./pages/Chat";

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
        <Route path="/" element={<Home />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}
