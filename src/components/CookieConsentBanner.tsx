import { useEffect, useState } from 'react';
import { Cookie, X } from 'lucide-react';

interface CookiePrefs {
  essential: true;
  preferences: boolean;
  decidedAt: string;
}

const STORAGE_KEY = 'vjemma_cookie_prefs_v1';

interface CookieConsentBannerProps {
  openSignal?: number;
  onOpenCookiePolicy: () => void;
}

export function CookieConsentBanner({ openSignal = 0, onOpenCookiePolicy }: CookieConsentBannerProps) {
  const [visible, setVisible] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [allowPreferences, setAllowPreferences] = useState(false); // Never pre-checked!

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        setVisible(true);
      } else {
        const parsed = JSON.parse(saved) as Partial<CookiePrefs>;
        setAllowPreferences(Boolean(parsed.preferences));
      }
    } catch {
      setVisible(true);
    }
  }, []);

  useEffect(() => {
    if (openSignal > 0) {
      setVisible(true);
      setShowPrefs(true);
    }
  }, [openSignal]);

  const savePrefs = (preferences: boolean) => {
    const record: CookiePrefs = {
      essential: true,
      preferences,
      decidedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
    setAllowPreferences(preferences);
    setVisible(false);
    setShowPrefs(false);
  };

  if (!visible) return null;

  return (
    <div
      className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-3xl rounded-2xl border border-[#A78BFA]/35 bg-[#160B2C]/95 p-4 text-xs text-[#DDD6FE] shadow-2xl backdrop-blur-md print:hidden sm:p-5"
      role="dialog"
      aria-label="Cookie preferences"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Cookie className="mt-0.5 h-5 w-5 shrink-0 text-[#E5C158]" />
          <div>
            <p className="font-display text-sm font-bold text-white">Cookie &amp; Privacy Preferences</p>
            <p className="mt-1 leading-relaxed text-[#C4B5FD]">
              We use essential storage to keep sign-in and site security working. Optional preference storage remembers playback settings. We do NOT run third-party advertising trackers.{' '}
              <button type="button" onClick={onOpenCookiePolicy} className="text-[#E5C158] underline hover:text-white">
                Read Cookie Policy
              </button>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Dismiss cookie notice"
          className="rounded-lg p-1 text-[#94A3B8] hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {showPrefs && (
        <div className="mt-3 space-y-2 rounded-xl border border-[#A78BFA]/20 bg-[#0D061A] p-3">
          <label className="flex items-center justify-between gap-3">
            <span>
              <strong className="text-white">Essential Cookies &amp; Storage</strong>
              <span className="block text-[11px] text-[#94A3B8]">Required for login security, forms, and saving this choice.</span>
            </span>
            <input type="checkbox" checked={true} disabled className="h-4 w-4 accent-[#7C3AED]" />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-[#A78BFA]/15 pt-2">
            <span>
              <strong className="text-white">Optional Playback Preferences</strong>
              <span className="block text-[11px] text-[#94A3B8]">Remembers volume, quality, and subtitle preferences.</span>
            </span>
            <input
              type="checkbox"
              checked={allowPreferences}
              onChange={(e) => setAllowPreferences(e.target.checked)}
              className="h-4 w-4 accent-[#7C3AED]"
            />
          </label>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {!showPrefs ? (
          <button
            type="button"
            onClick={() => setShowPrefs(true)}
            className="rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 font-medium text-[#DDD6FE] hover:bg-[#281450]"
          >
            Customize
          </button>
        ) : (
          <button
            type="button"
            onClick={() => savePrefs(allowPreferences)}
            className="rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 font-medium text-white hover:bg-[#281450]"
          >
            Save Selection
          </button>
        )}
        <button
          type="button"
          onClick={() => savePrefs(false)}
          className="rounded-lg border border-[#A78BFA]/30 bg-[#0D061A] px-3 py-1.5 font-medium text-[#DDD6FE] hover:bg-[#281450]"
        >
          Essential Only
        </button>
        <button
          type="button"
          onClick={() => savePrefs(true)}
          className="rounded-lg bg-[#7C3AED] px-4 py-1.5 font-semibold text-white hover:bg-[#6D28D9]"
        >
          Accept Optional
        </button>
      </div>
    </div>
  );
}
