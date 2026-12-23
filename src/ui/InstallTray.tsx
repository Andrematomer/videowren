import { useEffect, useState } from 'preact/hooks';
import { canPromptInstall, isIOS, isMobile, isStandalone, onInstallChange, promptInstall } from '../install.ts';

const KEY = 'pocket-cut:install-tray';
const QUIET_DAYS = 14;

const hushed = (): boolean => {
  try {
    const t = Number(localStorage.getItem(KEY));
    return !!t && Date.now() - t < QUIET_DAYS * 86400e3;
  } catch {
    return false;
  }
};
const hush = (): void => {
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage is blocked: the tray may come back next time */
  }
};

/**
 * The "add to home screen" tray at the bottom, shown once in a while to someone using the site in a phone browser.
 * The browser only tells a page that it CAN be installed (Chrome on Android sends an event) and does the install when asked; the tray itself is ours.
 * On iPhone there is no such event, so the tray tells where the button is instead.
 */
export function InstallTray() {
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState(false);
  useEffect(() => onInstallChange(() => tick((n) => n + 1)), []);
  const can = isMobile && !isStandalone && !hushed() && (isIOS || canPromptInstall());
  // not at once: let the app appear first
  useEffect(() => {
    if (!can) return setOpen(false);
    const id = window.setTimeout(() => setOpen(true), 1800);
    return () => clearTimeout(id);
  }, [can]);
  if (!can || !open) return null;
  const later = () => (hush(), setOpen(false));
  const install = async () => {
    if (isIOS) return setSteps(true);
    hush(); // whatever is answered in the browser's own question, the tray has done its part
    setOpen(false);
    await promptInstall();
  };
  return (
    <div class="install-tray" role="dialog" aria-label="Install VideoWren">
      <img src="./icons/icon.svg" alt="" width="40" height="40" />
      <div class="it-text">
        <b>Install VideoWren</b>
        {steps ? <span>Tap Share in the browser, then Add to Home Screen.</span> : <span>Opens full screen and works offline.</span>}
      </div>
      <button class="it-no" onClick={later}>
        {steps ? 'Got it' : 'Not now'}
      </button>
      {!steps && (
        <button class="it-yes" onClick={() => void install()}>
          {isIOS ? 'How' : 'Install'}
        </button>
      )}
    </div>
  );
}
