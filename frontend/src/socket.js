import { io } from "socket.io-client";

const SOCKET_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

let socketAuth = {};

// Update authentication for the next connection/reconnection
export const setSocketAuth = (auth) => {
  socketAuth = auth || {};
};

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  withCredentials: true,

  transports: ["websocket", "polling"],

  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 1000,

  // Always use the latest authentication information
  auth: (callback) => {
    callback(socketAuth);
  }
});