import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Send,
  UserRound,
  ShieldCheck,
  EllipsisVertical,
  Check,
  CheckCheck,
  Reply,
  X,
} from "lucide-react";
import "./Chat.css";
import { useNavigate } from "react-router-dom";

import { createGuestSession } from "../services/api";
import { socket, setSocketAuth } from "../socket";

// True only when the browser reloaded the page while on /chat.
const navigationEntry = performance.getEntriesByType("navigation")[0];
let pendingReload =
  navigationEntry?.type === "reload" &&
  new URL(navigationEntry.name).pathname === "/chat";

const SWIPE_TRIGGER = 56;
const LONG_PRESS_MS = 450;
const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

const MessageBubble = ({ item, quoted, onReply, onReact, children }) => {
  const [offset, setOffset] = useState(0);
  const start = useRef(null);
  const distance = useRef(0);
  const canReply = Boolean(item.serverId);

  const pressTimer = useRef(null);

  useEffect(() => () => clearTimeout(pressTimer.current), []);

  const reset = () => {
    clearTimeout(pressTimer.current);
    start.current = null;
    distance.current = 0;
    setOffset(0);
  };

  return (
    <div
      className={`message-bubble ${item.type}${offset ? " swiping" : ""}`}
      style={{ transform: `translateX(${offset}px)` }}
      tabIndex={canReply ? 0 : -1}
      title={canReply ? "Swipe or double-click to reply, hold or right-click to react" : undefined}
      onPointerDown={(e) => {
        if (!canReply || e.pointerType === "mouse") return;
        start.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        pressTimer.current = setTimeout(() => onReact(item), LONG_PRESS_MS);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = e.clientX - start.current.x;
        const dy = e.clientY - start.current.y;
        if (Math.hypot(dx, dy) > 8) clearTimeout(pressTimer.current);
        distance.current =
          Math.abs(dx) > Math.abs(dy) ? Math.max(0, Math.min(dx, 80)) : 0;
        setOffset(distance.current);
      }}
      onPointerUp={() => {
        if (distance.current >= SWIPE_TRIGGER) onReply(item);
        reset();
      }}
      onPointerCancel={reset}
      onContextMenu={(e) => {
        if (!canReply) return;
        e.preventDefault();
        onReact(item);
      }}
      onDoubleClick={() => canReply && onReply(item)}
      onKeyDown={(e) => canReply && e.key === "Enter" && onReply(item)}
    >
      {offset > 0 && <Reply className="swipe-icon" size={18} />}
      {item.replyToId && (
        <div className="message-quote">
          {quoted ? quoted.message : "Original message"}
        </div>
      )}
      <p>{item.message}</p>
      {children}
      {(item.myReaction || item.theirReaction) && (
        <div className="message-reactions">
          {item.myReaction}
          {item.theirReaction}
        </div>
      )}
    </div>
  );
};

const Chat = () => {
  const navigate = useNavigate();

  const [reloaded, setReloaded] = useState(() => pendingReload);
  const [status, setStatus] = useState("connecting");
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const [strangerTyping, setStrangerTyping] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [reactTo, setReactTo] = useState(null);

  const inputRef = useRef(null);
  const typingSentAt = useRef(0);
  const typingStopTimer = useRef(null);
  const typingHideTimer = useRef(null);
  const lastSeenSent = useRef(null);
  const messagesEndRef = useRef(null);
  const activeRef = useRef(false);
  const processingRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, strangerTyping, scrollToBottom]);

  // Tell the stranger their latest message was seen, once this tab is visible.
  useEffect(() => {
    const markSeen = () => {
      if (status !== "matched" || document.visibilityState !== "visible") return;

      const last = messages.findLast((item) => item.type === "stranger");
      if (!last?.serverId || last.serverId === lastSeenSent.current) return;

      lastSeenSent.current = last.serverId;
      socket.emit("chat:seen", { messageId: last.serverId });
    };

    markSeen();
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [messages, status]);

  // Typing and reply state never carry over to another chat.
  useEffect(() => {
    if (status === "matched") return;
    setStrangerTyping(false);
    setReplyTo(null);
    setReactTo(null);
    typingSentAt.current = 0;
    clearTimeout(typingStopTimer.current);
    clearTimeout(typingHideTimer.current);
  }, [status]);

  useEffect(() => {
    // After a reload, wait for the person to choose Home or New chat.
    if (reloaded) return;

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

      setStrangerTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          serverId: data.id,
          replyToId: data.replyToId,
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
            ? { ...item, serverId: data.messageId, deliveryStatus: "sent" }
            : item,
        ),
      );

      setIsSending(false);
    };

    const onTyping = (data) => {
      clearTimeout(typingHideTimer.current);
      setStrangerTyping(Boolean(data?.isTyping));

      // Hide the indicator even if the "stopped" event never arrives.
      if (data?.isTyping) {
        typingHideTimer.current = setTimeout(
          () => setStrangerTyping(false),
          4000,
        );
      }
    };

    // Seeing one message means everything sent before it was seen too.
    const onSeen = (data) => {
      setMessages((prev) => {
        const seenAt = prev.findIndex(
          (item) => item.type === "you" && item.serverId === data?.messageId,
        );
        if (seenAt === -1) return prev;

        return prev.map((item, i) =>
          i <= seenAt && item.deliveryStatus === "sent"
            ? { ...item, deliveryStatus: "seen" }
            : item,
        );
      });
    };

    const onReact = (data) => {
      setMessages((prev) =>
        prev.map((item) =>
          item.serverId && item.serverId === data?.messageId
            ? { ...item, theirReaction: data.emoji }
            : item,
        ),
      );
    };

    socket.on("chat:react", onReact);
    socket.on("chat:typing", onTyping);
    socket.on("chat:seen", onSeen);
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

      clearTimeout(typingStopTimer.current);
      clearTimeout(typingHideTimer.current);
      socket.off("chat:react", onReact);
      socket.off("chat:typing", onTyping);
      socket.off("chat:seen", onSeen);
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
  }, [reloaded]);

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

  const stopTyping = () => {
    clearTimeout(typingStopTimer.current);
    if (!typingSentAt.current) return;
    typingSentAt.current = 0;
    socket.emit("chat:typing", { isTyping: false });
  };

  const handleInput = (e) => {
    const value = e.target.value;
    setMessage(value);

    if (!value.trim()) return stopTyping();

    // At most one "typing" event every 2 seconds.
    if (Date.now() - typingSentAt.current > 2000) {
      typingSentAt.current = Date.now();
      socket.emit("chat:typing", { isTyping: true });
    }

    clearTimeout(typingStopTimer.current);
    typingStopTimer.current = setTimeout(stopTyping, 2000);
  };

  const startReply = (item) => {
    setReplyTo(item);
    inputRef.current?.focus();
  };

  // Choosing your current reaction again removes it.
  const react = (emoji) => {
    const target = messages.find((item) => item.id === reactTo);
    setReactTo(null);
    if (!target?.serverId || !isConnected || !socket.connected) return;

    const next = target.myReaction === emoji ? null : emoji;
    setMessages((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, myReaction: next } : item,
      ),
    );
    socket.emit("chat:react", { messageId: target.serverId, emoji: next });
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
        replyToId: replyTo?.serverId,
        timestamp: new Date().toISOString(),
        deliveryStatus: "sending",
      },
    ]);

    setIsSending(true);

    stopTyping();
    socket.emit("chat:send", {
      message: text,
      clientMessageId,
      replyToId: replyTo?.serverId,
    });
    setReplyTo(null);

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

  const deliveryMark = {
    sending: "Sending...",
    sent: <Check size={13} aria-label="Sent" />,
    seen: <CheckCheck size={13} className="seen" aria-label="Seen" />,
    failed: "Not sent",
  };

  if (reloaded) {
    return (
      <div className="chat-page">
        <div className="chat-empty">
          <p>Your last chat ended when the page reloaded.</p>
          <button
            type="button"
            className="chat-reconnect-btn"
            onClick={() => {
              pendingReload = false;
              setReloaded(false);
            }}
          >
            New chat
          </button>
          <button
            type="button"
            className="chat-home-btn glass"
            onClick={() => {
              pendingReload = false;
              navigate("/");
            }}
          >
            Home
          </button>
        </div>
      </div>
    );
  }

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
            <MessageBubble
              key={item.id}
              item={item}
              quoted={messages.find((m) => m.serverId === item.replyToId)}
              onReply={startReply}
              onReact={(target) => isConnected && setReactTo(target.id)}
            >
              <span>
                {formatTime(item.timestamp)}
                {item.type === "you" && deliveryMark[item.deliveryStatus]}
              </span>
            </MessageBubble>
          ),
        )}

        {strangerTyping && isConnected && (
          <div className="typing-bubble" role="status" aria-label="Stranger is typing">
            <i />
            <i />
            <i />
          </div>
        )}

        {isDown && messages.length > 0 && reconnectButton}

        <div ref={messagesEndRef} />
      </main>

      <div className="chat-footer-note">
        <ShieldCheck size={14} />
        Stay respectful. Never share sensitive personal information.
      </div>

      {reactTo && (
        <div
          className="reaction-bar glass"
          role="group"
          aria-label="React to message"
        >
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => react(emoji)}
              aria-label={`React ${emoji}`}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setReactTo(null)}
            aria-label="Close reactions"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {replyTo && (
        <div className="reply-preview glass">
          <div>
            <strong>
              Replying to {replyTo.type === "you" ? "yourself" : "stranger"}
            </strong>
            <p>{replyTo.message}</p>
          </div>
          <button
            type="button"
            className="chat-icon-btn"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
          >
            <X size={18} />
          </button>
        </div>
      )}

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
            ref={inputRef}
            type="text"
            aria-label="Message"
            placeholder="Type a message"
            value={message}
            onChange={handleInput}
            maxLength={2000}
            autoComplete="off"
            disabled={!isConnected}
          />
          <button
            type="submit"
            onPointerDown={(e) => e.preventDefault()} // keep the keyboard open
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