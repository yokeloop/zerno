// grain inside Telegram. The app hands the page its launch data in the address after # and
// takes a few requests through TelegramWebviewProxy; that is all we need of it, so no script of
// anyone else's runs on the page. The address changes as one walks, the data is read once here.
const launch = new URLSearchParams(typeof location === "undefined" ? "" : location.hash.slice(1));
/** Signed by Telegram, checked by the site; empty outside Telegram. */
export const launchData = launch.get("tgWebAppData") ?? "";
const app = typeof window === "undefined" ? undefined : (window as any).TelegramWebviewProxy as { postEvent(name: string, data: string): void } | undefined;
// not by the address: it is gone after the reload that follows a login
export const inTelegram = !!app;

const tell = (name: string, data: object | string = "") => {
  if (inTelegram) app!.postEvent(name, JSON.stringify(data));
};

/** Black all over, the whole height, and a swipe down is the crop's, not «close the app». */
export function settle(): void {
  if (!inTelegram) return;
  history.replaceState(null, "", location.pathname + location.search);
  // Telegram's own header has the name and the Back: `.tg` in the styles takes ours away on the phone
  document.documentElement.classList.add("tg");
  tell("web_app_ready");
  tell("web_app_expand");
  tell("web_app_set_header_color", { color: "#000000" });
  tell("web_app_set_background_color", { color: "#000000" });
  tell("web_app_set_bottom_bar_color", { color: "#000000" });
  tell("web_app_setup_swipe_behavior", { allow_vertical_swipe: false });
  const w = window as any;
  w.Telegram = { ...w.Telegram, WebView: { ...w.Telegram?.WebView, receiveEvent: (name: string) => name === "back_button_pressed" && history.back() } };
}
/** Telegram's own Back button: there while there is somewhere to go back to. */
export const backButton = (on: boolean) => tell("web_app_setup_back_button", { is_visible: on });
