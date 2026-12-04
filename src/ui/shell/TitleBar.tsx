import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import type { Theme } from "./useTheme";

export const APP_NAME = "Teaching Recorder";
export const APP_VERSION = "0.1.0";

/** Simple app mark: a screen with a record dot. */
const AppIcon = () => (
  <svg className="app-icon" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="1.5" y="3" width="17" height="11.5" rx="2.5" fill="none" stroke="#09aaff" strokeWidth="1.6" />
    <circle cx="10" cy="8.75" r="2.6" fill="#09aaff" />
    <rect x="6" y="16.5" width="8" height="1.6" rx="0.8" fill="#09aaff" />
  </svg>
);

interface Props {
  theme: Theme;
  onToggleTheme: () => void;
  maximized: boolean;
}

/** 38 px custom title bar: app name on the left, theme / pin / minimize / maximize / close on the right. */
export const TitleBar = ({ theme, onToggleTheme, maximized }: Props) => {
  const [pinned, setPinned] = useState(false);
  const [isMax, setIsMax] = useState(maximized);

  useEffect(() => {
    void window.recorderApi.isWindowMaximized().then(setIsMax);
    return window.recorderApi.onWindowMaximized(setIsMax);
  }, []);

  return (
    <div className={`titlebar${isMax ? " maximized" : ""}`}>
      <div className="title-left">
        <AppIcon />
        <span>{APP_NAME} {APP_VERSION}</span>
      </div>
      <div className="caption-buttons">
        <button className="caption-button" onClick={onToggleTheme} title={theme === "dark" ? "Dark" : "Light"} aria-label="Toggle theme">
          <span className="theme-toggle">
            <Icon name="moon" size={14} className="moon" />
            <Icon name="sun" size={14} className="sun" />
          </span>
        </button>
        <button
          className="caption-button"
          onClick={() => void window.recorderApi.togglePinWindow().then(setPinned)}
          title="Always on top"
          aria-pressed={pinned}
        >
          <Icon name={pinned ? "pin_off" : "pin"} size={13} />
        </button>
        <button className="caption-button" onClick={() => void window.recorderApi.minimizeWindow()} title="Minimize">
          <Icon name="minus" size={14} />
        </button>
        <button className="caption-button" onClick={() => void window.recorderApi.toggleMaximizeWindow().then(setIsMax)} title="Maximize or restore">
          <Icon name={isMax ? "copy" : "square"} size={12} />
        </button>
        <button className="caption-button close" onClick={() => void window.recorderApi.closeWindow()} title="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
    </div>
  );
};
