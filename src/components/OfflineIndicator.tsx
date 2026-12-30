import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-400/50 bg-[#1A0E33]/95 px-4 py-2.5 text-xs font-semibold text-amber-200 shadow-2xl backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
      <span>You are offline — showing saved catalog details. Reconnect to stream videos.</span>
    </div>
  );
}
