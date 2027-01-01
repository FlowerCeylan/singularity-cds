/// <reference types="vite/client" />

interface VinylDesktopBridge {
  isDesktop: boolean;
  platform: string;
  pickFolder: () => Promise<{ absPath: string; label: string } | null>;
}

declare global {
  interface Window {
    vinylDesktop?: VinylDesktopBridge;
  }
}

export {};
