"use client";

import { useSiteNotice } from "./SiteNotice";

import { useEffect } from "react";

/** 为 Markdown 代码块提供轻量复制交互，不影响服务端生成的正文 HTML。 */
export function CodeCopyInitializer() {
  const notify = useSiteNotice();
  useEffect(() => {
    const onClick = async (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const expandButton = target.closest<HTMLButtonElement>("button[data-code-expand]");
      if (expandButton) {
        const block = expandButton.closest<HTMLElement>(".code-block[data-code-collapsible]");
        if (!block) return;
        const isCollapsed = block.dataset.collapsed !== "false";
        const nextCollapsed = !isCollapsed;
        const source = block.querySelector<HTMLTemplateElement>("template[data-code-source]")?.content.textContent;
        const code = block.querySelector("pre code");
        if (source != null && code) {
          const sourceLines = source.split("\n");
          const previewLines = Number(block.dataset.codePreviewLines) || 12;
          const visibleLines = nextCollapsed ? sourceLines.slice(0, previewLines) : sourceLines;
          const fragment = document.createDocumentFragment();
          for (const [index, text] of visibleLines.entries()) {
            if (index > 0) fragment.append(document.createTextNode("\n"));
            const line = document.createElement("span");
            line.className = "line";
            line.textContent = text || " ";
            fragment.append(line);
          }
          code.replaceChildren(fragment);
        }
        block.dataset.collapsed = nextCollapsed ? "true" : "false";
        expandButton.setAttribute("aria-expanded", String(!nextCollapsed));
        const actionLabel = nextCollapsed ? "展开全部代码" : "收起代码";
        expandButton.setAttribute("aria-label", actionLabel);
        expandButton.title = actionLabel;
        const label = expandButton.querySelector<HTMLElement>(".code-expand-toggle__label");
        if (label) {
          label.textContent = nextCollapsed
            ? `展开全部代码${block.dataset.lines ? `（${block.dataset.lines} 行）` : ""}`
            : "收起代码";
        }
        return;
      }

      const button = target.closest<HTMLButtonElement>("button[data-code-copy]");
      if (!button) return;
      const block = button.closest(".code-block");
      const code = block?.querySelector("pre code");
      if (!code) return;
      const lines = Array.from(code.querySelectorAll<HTMLElement>(".line"));
      const source = block?.querySelector<HTMLTemplateElement>("template[data-code-source]")?.content.textContent;
      const text = source ?? (lines.length > 0 ? lines.map((line) => line.textContent ?? "").join("\n") : code.textContent ?? "").replace(/\n$/, "");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        try {
          if (!document.execCommand("copy")) throw new Error();
        } catch {
          notify("复制失败，请手动选择代码复制");
          return;
        } finally {
          textarea.remove();
          button.focus({ preventScroll: true });
        }
      }
      notify("代码已复制");
      button.dataset.state = "copied";
      window.setTimeout(() => {
        if (button.isConnected) button.dataset.state = "idle";
      }, 1600);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [notify]);

  return null;
}
