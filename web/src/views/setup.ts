import { h } from "../dom";

const INSTALL_UV = "curl -LsSf https://astral.sh/uv/install.sh | sh";
const INSTALL_AI = 'uv tool install "git+https://github.com/apurbapokharel/french#subdirectory=ai"';
const RUN_AI = "french-ai serve";

function command(text: string): HTMLElement {
  return h("pre", { class: "command" }, h("code", {}, text));
}

/**
 * Instructions for installing and running the local AI server.
 *
 * @returns the page element
 */
export function setupView(): HTMLElement {
  return h(
    "article",
    { class: "page setup" },
    h("h2", {}, "Set up speaking practice"),
    h(
      "p",
      {},
      "Speaking drills use a small program, the local AI, that runs on your own computer. It listens to your recordings and shows what it heard. Your voice never leaves your device: nothing is sent to a cloud service and no recording is saved.",
    ),
    h("p", { class: "muted" }, "Works on macOS (Apple Silicon) and Linux. Everything else on this site works without it."),
    h("h3", {}, "1. Install uv"),
    h(
      "p",
      {},
      "uv installs and runs Python programs. Open a terminal and run the command below, then open a new terminal. If you already have uv, skip this step. ",
      h("a", { href: "https://docs.astral.sh/uv/getting-started/installation/", target: "_blank", rel: "noopener" }, "Other ways to install uv"),
      ".",
    ),
    command(INSTALL_UV),
    h("h3", {}, "2. Install the local AI"),
    command(INSTALL_AI),
    h("h3", {}, "3. Start it"),
    command(RUN_AI),
    h(
      "p",
      {},
      "Keep the terminal open while you practise. The first start downloads the speech model once (about 480 MB), so it can take a few minutes. After that it works offline.",
    ),
    h(
      "p",
      {},
      "The badge at the top of the page shows the local AI's state. When it says it's connected, open any lesson and scroll to Speak.",
    ),
    h("h3", {}, "Stopping it"),
    h("p", {}, "Press Ctrl+C in the terminal, or close it."),
  );
}
