import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Send,
  SkipForward,
  LogOut,
  MessageCircle,
  Wifi,
  WifiOff,
  LoaderCircle,
  UserRound,
  ShieldCheck,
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

  const messagesEndRef = useRef(null);
  const activeRef = useRef(false);
  const processingRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
    });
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
        : item
    )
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

    const ownMessage = {
      id: clientMessageId,
      type: "you",
      message: text,
      timestamp: new Date().toISOString(),
      deliveryStatus: "sending",
    };

    setMessages((prev) => [...prev, ownMessage]);

    setIsSending(true);

    socket.emit("chat:send", {
      message: text,
      clientMessageId,
    });

    setMessage("");
    setError("");
  };

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getStatusText = () => {
    switch (status) {
      case "connecting":
        return "Connecting...";
      case "searching":
        return "Finding a stranger...";
      case "matched":
        return "Connected with a stranger";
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

  return (
    <div className="chat-page">
      <header className="chat-header">
        <div className="chat-header-left">
          <button
            className="chat-back-btn"
            onClick={leaveChat}
            aria-label="Go back"
          >
            <ArrowLeft size={20} />
          </button>

          <div className="chat-brand">
            <div className="chat-brand-icon">
              <MessageCircle size={22} />
            </div>

            <div>
              <h2>StrangerChat</h2>
              <span>Anonymous conversations</span>
            </div>
          </div>
        </div>

        <button className="chat-leave-btn" onClick={leaveChat}>
          <LogOut size={17} />
          <span>Leave</span>
        </button>
      </header>

      <main className="chat-main">
        <section className="chat-container">
          <div className="chat-status-bar">
            <div className="chat-status-left">
              <div className={`status-indicator ${status}`}>
                {status === "matched" ? (
                  <Wifi size={17} />
                ) : status === "disconnected" || status === "error" ? (
                  <WifiOff size={17} />
                ) : (
                  <LoaderCircle size={17} className="spin" />
                )}
              </div>

              <div>
                <strong>{getStatusText()}</strong>
                <span>
                  {status === "matched"
                    ? "Your conversation is private"
                    : "Waiting for a connection"}
                </span>
              </div>
            </div>

            {status === "matched" && (
              <div className="anonymous-badge">
                <ShieldCheck size={15} />
                Anonymous
              </div>
            )}
          </div>

          {error && <div className="chat-error">{error}</div>}

          <div className="chat-messages">
            {messages.length === 0 && (
              <div className="chat-empty">
                <div className="chat-empty-icon">
                  <UserRound size={34} />
                </div>

                <h3>
                  {status === "matched"
                    ? "Start a conversation"
                    : status === "partner-left"
                      ? "Your stranger has left"
                      : "Looking for someone..."}
                </h3>

                <p>
                  {status === "matched"
                    ? "Say hello and start chatting anonymously."
                    : status === "partner-left"
                      ? "You can find another stranger and continue chatting."
                      : "Please wait while we connect you with a random stranger."}
                </p>
              </div>
            )}

            {messages.map((item) => (
              <div
                key={item.id}
                className={
                  item.type === "system"
                    ? "message-system"
                    : `message-row ${item.type === "you" ? "message-own" : "message-stranger"}`
                }
              >
                {item.type === "system" ? (
                  <span>{item.message}</span>
                ) : (
                  <div className="message-bubble">
                    <p>{item.message}</p>
                    <span>
                      {formatTime(item.timestamp)}

                      {item.type === "you" &&
                        item.deliveryStatus === "sending" &&
                        " · Sending..."}

                      {item.type === "you" &&
                        item.deliveryStatus === "sent" &&
                        " · Sent"}

                      {item.type === "you" &&
                        item.deliveryStatus === "failed" &&
                        " · Not sent"}
                    </span>
                  </div>
                )}
              </div>
            ))}

            <div ref={messagesEndRef} />
          </div>

          <div className="chat-actions">
            {status === "matched" ? (
              <>
                <form className="chat-input-form" onSubmit={sendMessage}>
                  <input
                    type="text"
                    placeholder="Type your message..."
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
                    <Send size={19} />
                  </button>
                </form>

                <button
                  className="chat-next-btn"
                  onClick={nextStranger}
                  disabled={isProcessing}
                >
                  <SkipForward size={18} />
                  Next Stranger
                </button>
              </>
            ) : (
              <button
                className="chat-find-btn"
                onClick={async () => {
                  try {
                    setError("");

                    // Socket is already connected.
                    // Send a new matching request directly.
                    if (socket.connected) {
                      findStranger();
                      return;
                    }

                    // Socket is disconnected. Create a fresh guest session.
                    setStatus("connecting");

                    await connectAsGuest();
                  } catch (err) {
                    console.error("Reconnect error:", err);

                    setStatus("error");

                    setError(
                      err.response?.data?.message ||
                        err.message ||
                        "Could not reconnect.",
                    );
                  }
                }}
                disabled={status === "connecting" || status === "searching"}
              >
                {status === "connecting" ? (
                  <>
                    <LoaderCircle size={19} className="spin" />
                    Connecting...
                  </>
                ) : status === "searching" ? (
                  <>
                    <LoaderCircle size={19} className="spin" />
                    Searching...
                  </>
                ) : status === "partner-left" ? (
                  <>
                    <SkipForward size={19} />
                    Find Another Stranger
                  </>
                ) : (
                  <>
                    <Wifi size={19} />
                    Reconnect
                  </>
                )}
              </button>
            )}
          </div>

          <div className="chat-footer-note">
            <ShieldCheck size={14} />
            Stay respectful. Never share sensitive personal information.
          </div>
        </section>
      </main>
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
