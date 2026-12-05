"use client";

import { create } from "zustand";
import { login as apiLogin, signup as apiSignup, getMe, logoutSession, type UserProfile } from "./api";

interface AuthState {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, full_name?: string) => Promise<void>;
  logout: () => void;
  setUser: (user: UserProfile | null) => void;
  hydrate: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: false,

  login: async (email: string, password: string) => {
    set({ isLoading: true });
    try {
      const res = await apiLogin(email, password);
      localStorage.setItem("clipforge_token", res.access_token);
      set({
        user: res.user,
        token: res.access_token,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  signup: async (email: string, password: string, full_name?: string) => {
    set({ isLoading: true });
    try {
      const res = await apiSignup(email, password, full_name);
      localStorage.setItem("clipforge_token", res.access_token);
      set({
        user: res.user,
        token: res.access_token,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  logout: async () => {
    try {
      if (typeof window !== "undefined" && localStorage.getItem("clipforge_token")) {
        await logoutSession();
      }
    } catch {
      // Ignore network errors and clear local session cleanly
    } finally {
      localStorage.removeItem("clipforge_token");
      set({ user: null, token: null, isAuthenticated: false });
      window.location.href = "/login";
    }
  },

  setUser: (user: UserProfile | null) => {
    set({ user, isAuthenticated: !!user });
  },

  hydrate: async () => {
    const token = localStorage.getItem("clipforge_token");
    if (!token) {
      set({ user: null, token: null, isAuthenticated: false });
      return;
    }
    set({ token, isLoading: true });
    try {
      const user = await getMe();
      set({ user, token, isAuthenticated: true, isLoading: false });
    } catch {
      localStorage.removeItem("clipforge_token");
      set({ user: null, token: null, isAuthenticated: false, isLoading: false });
    }
  },
}));
