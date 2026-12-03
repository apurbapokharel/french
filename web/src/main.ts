import "./style.css";
import { fetchHealth, healthStatus } from "./ai";
import { startRouter } from "./router";
import { initSpeech } from "./speech";

const POLL_MS = 5000;
const badge = document.querySelector<HTMLElement>("#ai-status")!;

async function updateBadge(): Promise<void> {
  const health = await fetchHealth();
  const status = health && healthStatus(health);
  if (health && status === "ready") {
    badge.dataset.state = "connected";
    badge.textContent = "Local AI: connected";
    badge.title = `Server ${health.server_version}, API ${health.api_version}, ${health.model} on ${health.engine}`;
  } else if (health && status === "loading") {
    badge.dataset.state = "loading";
    badge.textContent = "Local AI: loading model…";
    badge.title = `Server ${health.server_version}, API ${health.api_version}`;
  } else if (health) {
    badge.dataset.state = "error";
    badge.textContent = "Local AI: model failed to load";
    badge.title = health.error ?? "";
  } else {
    badge.dataset.state = "offline";
    badge.textContent = "Local AI: not running";
    badge.title = "";
  }
  setTimeout(updateBadge, POLL_MS);
}

initSpeech();
startRouter(document.querySelector<HTMLElement>("#app")!);
updateBadge();
