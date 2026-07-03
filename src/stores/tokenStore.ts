import { create } from "zustand";

export interface TokenData {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  round: number;
}

interface TokenState extends TokenData {
  history: TokenData[];

  update: (data: TokenData) => void;
  reset: () => void;
}

export const useTokenStore = create<TokenState>((set) => ({
  promptTokens: 0,
  completionTokens: 0,
  cacheHitTokens: 0,
  cacheMissTokens: 0,
  round: 0,
  history: [],

  update: (data) =>
    set((state) => ({
      ...data,
      history: [...state.history, data].slice(-100), // keep last 100 rounds
    })),

  reset: () =>
    set({
      promptTokens: 0,
      completionTokens: 0,
      cacheHitTokens: 0,
      cacheMissTokens: 0,
      round: 0,
      history: [],
    }),
}));
