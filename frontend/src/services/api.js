
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json"
  }
});

// Avoid duplicate guest creation during React development checks.
let guestSessionPromise = null;

export const createGuestSession = async () => {
  if (!guestSessionPromise) {
    guestSessionPromise = api
      .post("/api/auth/guest")
      .then((response) => response.data)
      .catch((error) => {
        guestSessionPromise = null;
        throw error;
      });
  }

  return guestSessionPromise;
};

export default api;
