export function notify(message, tone = "success") {
  window.dispatchEvent(
    new CustomEvent("recoverai:toast", { detail: { message, tone } })
  );
}
