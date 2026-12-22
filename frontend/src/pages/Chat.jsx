import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Send,
  UserRound,
  ShieldCheck,
  EllipsisVertical,
} from "lucide-react";
import "./Chat.css";
import { useNavigate } from "react-router-dom";

import { createGuestSession } from "../services/api";
import { socket, setSocketAuth } from "../socket";

const Chat = () => {
  const navigate = useNavigate();

  const [status, setStatus] = useState("connecting");
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const messagesEndRef = useRef(null);
  const activeRef = useRef(false);
  const processingRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    activeRef.current = true;

    const addSystemMessage = (text) => {
      if (!activeRef.current) return;

      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          type: "system",
          message: text,
          timestamp: new Date().toISOString(),
        },
      ]);
    };

    const onConnect = () => {
      if (!activeRef.current) return;

      console.log("SOCKET CONNECTED:", socket.id);

      setError("");
      setMessages([]);
      setStatus("searching");

      processingRef.current = true;
      setIsProcessing(true);

      socket.emit("match:start");
    };

    const onDisconnect = (reason) => {
      if (!activeRef.current) return;

      console.log("SOCKET DISCONNECTED:", reason);

      processingRef.current = false;
      setIsProcessing(false);
      setIsSending(false);

      setMessages((prev) =>
        prev.map((item) =>
          item.type === "you" && item.deliveryStatus === "sending"
            ? { ...item, deliveryStatus: "failed" }
            : item,
        ),
      );

      setStatus("disconnected");
      setError("Connection lost. Please reconnect.");
    };

    const onConnectError = (err) => {
      console.error("SOCKET ERROR:", err.message);

      if (!activeRef.current) return;

      if (err.message === "Guest session expired") {
        try {
          sessionStorage.removeItem("guestId");
        } catch {}
      }

      processingRef.current = false;
      setIsProcessing(false);

      setStatus("error");
      setError(err.message || "Unable to connect to chat server.");
    };

    const onWaiting = () => {
      if (!activeRef.current) return;

      setStatus("searching");
      setError("");

      processingRef.current = false;
      setIsProcessing(false);
    };

    const onMatched = (data) => {
      if (!activeRef.current) return;

      console.log("MATCHED:", data);

      setStatus("matched");
      setError("");
      processingRef.current = false;
      setIsProcessing(false);

      addSystemMessage("You are now connected with a stranger.");
    };

    const onMatchError = (data) => {
      if (!activeRef.current) return;

      console.error("MATCH ERROR:", data);

      setStatus("error");
      setError(data?.message || "Matching failed. Please try again.");

      processingRef.current = false;
      setIsProcessing(false);
    };

    const onReceiveMessage = (data) => {
      if (!activeRef.current || !data) return;

      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          type: "stranger",
          message: data.message,
          timestamp: data.createdAt || new Date().toISOString(),
        },
      ]);
    };

    const onPartnerLeft = (data) => {
      if (!activeRef.current) return;

      setStatus("partner-left");

      processingRef.current = false;
      setIsProcessing(false);
      setIsSending(false);

      addSystemMessage(
        data?.reason === "stranger_disconnected"
          ? "The stranger disconnected."
          : "The stranger has left the chat.",
      );
    };

    const onChatError = (data) => {
      if (!activeRef.current) return;

      setMessages((prev) =>
        prev.map((item) => {
          const shouldUpdate = data?.clientMessageId
            ? item.id === data.clientMessageId
            : item.type === "you" && item.deliveryStatus === "sending";

          return shouldUpdate ? { ...item, deliveryStatus: "failed" } : item;
        }),
      );

      setIsSending(false);
      setError(data?.message || "Message could not be sent.");
    };

    const onChatDelivered = (data) => {
      if (!activeRef.current) return;

      setMessages((prev) =>
        prev.map((item) =>
          item.id === data?.clientMessageId
            ? { ...item, deliveryStatus: "sent" }
            : item,
        ),
      );

      setIsSending(false);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("match:waiting", onWaiting);
    socket.on("match:found", onMatched);
    socket.on("match:error", onMatchError);
    socket.on("match:ended", onPartnerLeft);
    socket.on("chat:message", onReceiveMessage);
    socket.on("chat:error", onChatError);
    socket.on("chat:delivered", onChatDelivered);

    const initializeChat = async () => {
      try {
        setStatus("connecting");
        setError("");

        await connectAsGuest();
      } catch (err) {
        console.error("Guest session error:", err);

        if (!activeRef.current) return;

        setStatus("error");
        setError(
          err.response?.data?.message ||
            err.message ||
            "Could not create guest session.",
        );
      }
    };

    initializeChat();

    return () => {
      activeRef.current = false;

      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("match:waiting", onWaiting);
      socket.off("match:found", onMatched);
      socket.off("match:error", onMatchError);
      socket.off("match:ended", onPartnerLeft);
      socket.off("chat:message", onReceiveMessage);
      socket.off("chat:error", onChatError);
      socket.off("chat:delivered", onChatDelivered);

      socket.disconnect();
    };
  }, []);

  const findStranger = () => {
    if (!socket.connected) {
      setError("You are not connected to the server.");
      return;
    }

    if (processingRef.current) return;

    processingRef.current = true;
    setIsProcessing(true);

    setError("");
    setMessages([]);
    setStatus("searching");

    socket.emit("match:start");
  };

  const nextStranger = () => {
    if (!socket.connected) {
      setError("Connection lost. Please reconnect.");
      return;
    }

    if (processingRef.current) return;

    processingRef.current = true;
    setIsProcessing(true);

    setError("");
    setMessages([]);
    setStatus("searching");

    socket.emit("match:next");
  };

  const leaveChat = () => {
    socket.disconnect();
    navigate("/");
  };

  const sendMessage = (e) => {
    e.preventDefault();

    const text = message.trim();

    if (!text || status !== "matched" || !socket.connected || isSending) {
      return;
    }

    if (text.length > 2000) {
      setError("Message cannot exceed 2000 characters.");
      return;
    }

    const clientMessageId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    setMessages((prev) => [
      ...prev,
      {
        id: clientMessageId,
        type: "you",
        message: text,
        timestamp: new Date().toISOString(),
        deliveryStatus: "sending",
      },
    ]);

    setIsSending(true);

    socket.emit("chat:send", { message: text, clientMessageId });

    setMessage("");
    setError("");
  };

  const formatTime = (timestamp) =>
    new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

  const getStatusText = () => {
    switch (status) {
      case "connecting":
        return "Connecting...";
      case "searching":
        return "Finding a stranger...";
      case "matched":
        return "Chatting with a stranger";
      case "partner-left":
        return "Stranger disconnected";
      case "disconnected":
        return "Disconnected";
      case "error":
        return "Connection error";
      default:
        return "Ready";
    }
  };

  const isConnected = status === "matched";
  const isBusy = status === "connecting" || status === "searching";

  const handlePrimary = async () => {
    if (isConnected) return nextStranger();

    try {
      setError("");
      if (socket.connected) return findStranger();

      setStatus("connecting");
      await connectAsGuest();
    } catch (err) {
      console.error("Reconnect error:", err);
      setStatus("error");
      setError(
        err.response?.data?.message || err.message || "Could not reconnect.",
      );
    }
  };

  const isDown = status === "disconnected" || status === "error";

  const reconnectButton = (
    <button type="button" className="chat-reconnect-btn" onClick={handlePrimary}>
      Reconnect
    </button>
  );

  const subtitle = isConnected
    ? "Your conversation is anonymous"
    : status === "partner-left"
      ? "Tap Next to find someone new"
      : "Waiting for a connection";

  const deliveryText = {
    sending: " · Sending...",
    sent: " · Sent",
    failed: " · Not sent",
  };

  return (
    <div className="chat-page">
      <header className="chat-header glass">
        <button className="chat-icon-btn" onClick={leaveChat} aria-label="Go back">
          <ArrowLeft size={20} />
        </button>

        <div className="chat-avatars" aria-hidden="true">
          <img className="chat-avatar" src="/favicon.svg" alt="" />
        </div>

        <div className="chat-title" aria-live="polite">
          <h1>{getStatusText()}</h1>
          <p>{subtitle}</p>
        </div>

        <div
          className="chat-menu"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMenuOpen(false);
          }}
          onKeyDown={(e) => e.key === "Escape" && setMenuOpen(false)}
        >
          <button
            type="button"
            className="chat-icon-btn"
            onClick={(e) => {
              e.currentTarget.focus(); // iOS Safari does not focus on tap
              setMenuOpen((open) => !open);
            }}
            aria-label="More options"
            aria-expanded={menuOpen}
          >
            <EllipsisVertical size={22} />
          </button>

          {menuOpen && (
            <button type="button" className="chat-leave-btn" onClick={leaveChat}>
              Leave chat
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="chat-error glass" role="alert">
          {error}
        </div>
      )}

      <main className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className={`chat-empty-icon glass ${isBusy ? "pulse" : ""}`}>
              <UserRound size={46} />
            </div>
            <p>
              {isConnected
                ? "Say hello and start chatting."
                : status === "partner-left"
                  ? "Your stranger has left."
                  : isBusy
                    ? "Looking for someone..."
                    : "You are not connected."}
            </p>
            {isDown && reconnectButton}
          </div>
        )}

        {messages.map((item) =>
          item.type === "system" ? (
            <div key={item.id} className="message-system">
              {item.message}
            </div>
          ) : (
            <div key={item.id} className={`message-bubble ${item.type}`}>
              <p>{item.message}</p>
              <span>
                {formatTime(item.timestamp)}
                {item.type === "you" && deliveryText[item.deliveryStatus]}
              </span>
            </div>
          ),
        )}

        {isDown && messages.length > 0 && reconnectButton}

        <div ref={messagesEndRef} />
      </main>

      <div className="chat-footer-note">
        <ShieldCheck size={14} />
        Stay respectful. Never share sensitive personal information.
      </div>

      <footer className="chat-dock glass">
        <button
          type="button"
          className="chat-next-btn"
          onClick={handlePrimary}
          disabled={isBusy || isDown || isProcessing}
        >
          Next
        </button>

        <form className="chat-input-form" onSubmit={sendMessage}>
          <input
            type="text"
            aria-label="Message"
            placeholder="Type a message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={2000}
            autoComplete="off"
            disabled={!isConnected}
          />
          <button
            type="submit"
            disabled={!message.trim() || !isConnected || isSending}
            aria-label="Send message"
          >
            <Send size={20} />
          </button>
        </form>
      </footer>
    </div>
  );
};

const connectAsGuest = async () => {
  let guestId = null;

  try {
    guestId = sessionStorage.getItem("guestId");
  } catch {}

  if (!guestId) {
    const response = await createGuestSession();
    guestId = response?.guest?.id;

    if (!guestId) {
      throw new Error("Guest ID not received from server.");
    }

    try {
      sessionStorage.setItem("guestId", guestId);
    } catch {}
  }

  setSocketAuth({ guestId });

  if (!socket.connected) {
    socket.connect();
  }
};

export default Chat;