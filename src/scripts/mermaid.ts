/** Enhance static Mermaid fences without touching React island DOM. */
export function enhanceMermaid(article: Element) {
  article.querySelectorAll<HTMLPreElement>("pre").forEach((pre) => {
    if (pre.closest("astro-island")) return;
    const code = pre.querySelector("code");
    const language = pre.dataset.language || code?.className.match(/language-(\S+)/)?.[1];
    if (language !== "mermaid") return;
    const diagram = document.createElement("div");
    diagram.className = "mermaid-diagram";
    diagram.textContent = code?.textContent || pre.textContent || "";
    pre.replaceWith(diagram);
  });
  const diagrams = [
    ...article.querySelectorAll<HTMLElement>(".mermaid-diagram"),
  ]
    .filter((el) => !el.closest("astro-island") && !el.dataset.mermaidEnhanced)
    .map((el) => {
      el.dataset.mermaidEnhanced = "true";
      return { el, source: el.textContent || "" };
    });
  if (diagrams.length) {
    const prefix = "diagram-" + crypto.randomUUID();
    const fallback = (el: HTMLElement, source: string) => {
      const message = document.createElement("p");
      message.textContent = "图表暂时无法显示，以下是源代码。";
      const code = document.createElement("pre");
      code.textContent = source;
      el.replaceChildren(message, code);
      el.removeAttribute("aria-busy");
      delete el.dataset.theme;
    };
    const load = () =>
      import("mermaid")
        .then(({ default: mermaid }) => {
          const theme = (): "dark" | "default" =>
            document.documentElement.classList.contains("dark")
              ? "dark"
              : "default";
          let desired = theme(),
            revision = 0,
            completed = -1,
            rendering = false;
          const render = async () => {
            if (rendering) return;
            rendering = true;
            try {
              while (completed !== revision) {
                const version = revision,
                  currentTheme = desired;
                mermaid.initialize({
                  startOnLoad: false,
                  securityLevel: "strict",
                  theme: currentTheme,
                });
                for (const [index, { el, source }] of diagrams.entries()) {
                  if (version !== revision) break;
                  el.setAttribute("aria-busy", "true");
                  try {
                    const { svg } = await mermaid.render(
                      prefix + "-" + version + "-" + index,
                      source,
                    );
                    if (version === revision) {
                      el.innerHTML = svg;
                      el.dataset.theme = currentTheme;
                      el.removeAttribute("aria-busy");
                    }
                  } catch {
                    if (version === revision) fallback(el, source);
                  }
                }
                completed = version;
              }
            } finally {
              rendering = false;
            }
          };
          new MutationObserver(() => {
            const next = theme();
            if (next !== desired) {
              desired = next;
              revision++;
              void render();
            }
          }).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class"],
          });
          void render();
        })
        .catch(() =>
          diagrams.forEach(({ el, source }) => fallback(el, source)),
        );
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: "300px" },
    );
    for (const { el } of diagrams) observer.observe(el);
  }
}
