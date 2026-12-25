// ==UserScript==
// @name         Gmail: highlight unsubscribe
// @namespace    https://github.com/edwardbaeg/dotfiles
// @version      2026.12.25.1
// @description  Outline the unsubscribe link(s) in every open Gmail message
// @match        https://mail.google.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=mail.google.com
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/edwardbaeg/dotfiles/master/browser/userscripts/gmail-unsubscribe.user.js
// @downloadURL  https://raw.githubusercontent.com/edwardbaeg/dotfiles/master/browser/userscripts/gmail-unsubscribe.user.js
// ==/UserScript==

(function main() {
  "use strict";

  // Text a person reads: "Unsubscribe", "opt out", "Manage your email preferences"…
  const TEXT_RE =
    /\bunsubscribe\b|\bunsub\b|\bopt[\s-]?out\b|stop receiving|manage (your )?(email |mail |notification )?(preferences|subscriptions?|settings)|(email|subscription|communication) preferences|update (your )?preferences/i;
  // Words in a link's URL
  const HREF_STRONG_RE = /unsubscribe|[/_.?&=-]unsub|opt-?out|list-manage\.com\/unsubscribe/i;
  const HREF_WEAK_RE = /preferences|manage[-_]?subscription|email[-_]?settings|subscription[-_]?center/i;

  const STYLE_PRIMARY = {
    outline: "3px solid #e53935",
    "outline-offset": "2px",
    "background-color": "rgba(229, 57, 53, 0.12)",
    "border-radius": "3px",
  };
  const STYLE_SECONDARY = {
    outline: "1px dashed #e53935",
    "outline-offset": "1px",
  };
  const MARK = "data-unsub-highlight";

  /** Last body text length we scanned, per message body, so we only rescan on change. */
  const scanned = new WeakMap();

  function applyStyle(el, style, kind) {
    for (const [prop, value] of Object.entries(style)) {
      el.style.setProperty(prop, value, "important");
    }
    el.setAttribute(MARK, kind);
  }

  function clearMarks(root) {
    for (const el of root.querySelectorAll(`[${MARK}]`)) {
      for (const prop of [...Object.keys(STYLE_PRIMARY), ...Object.keys(STYLE_SECONDARY)]) {
        el.style.removeProperty(prop);
      }
      el.removeAttribute(MARK);
    }
  }

  function textOf(el) {
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }

  /**
   * Score every link in a message body; fall back to plain text that mentions
   * unsubscribing when no link qualifies.
   * @returns {{el: Element, score: number}[]} in document order
   */
  function findCandidates(body) {
    const found = new Map();
    const add = (el, score) => {
      if (score > (found.get(el) ?? 0)) found.set(el, score);
    };

    // 1. Links whose text or URL says unsubscribe.
    for (const a of body.querySelectorAll("a[href]")) {
      const text = textOf(a);
      const href = a.getAttribute("href") || "";
      if (text.length < 80 && TEXT_RE.test(text)) add(a, 3);
      else if (HREF_STRONG_RE.test(href)) add(a, 2);
      else if (HREF_WEAK_RE.test(href)) add(a, 1);
    }

    // 2. Sentences like "To unsubscribe, click here": find the link next to the words.
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!TEXT_RE.test(node.nodeValue || "")) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest("a[href]")) continue; // already handled as a link

      const block = parent.closest("p, li, td, div") || parent;
      const links = [...block.querySelectorAll("a[href]")].filter((a) => textOf(a).length < 80);
      // The link that belongs to the words: the first one after them, else the last one before.
      const after = links.find((a) => node.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
      const nearest = after ?? links.at(-1);
      // In a big block (a whole email body) the "nearest" link may have nothing to do with the words.
      if (nearest && textOf(block).length < 400) {
        add(nearest, 2);
      } else if (textOf(parent).length < 200) {
        add(parent, 1); // no link to point at: mark the words themselves
      }
    }

    const order = [...body.querySelectorAll("*")];
    return [...found.entries()]
      .map(([el, score]) => ({ el, score }))
      .sort((a, b) => order.indexOf(a.el) - order.indexOf(b.el));
  }

  function highlightBody(body) {
    clearMarks(body);
    const candidates = findCandidates(body);
    if (candidates.length === 0) return;

    const best = Math.max(...candidates.map((c) => c.score));
    // Only show weak matches when nothing better exists.
    const shown = candidates.filter((c) => c.score >= Math.min(best, 2));
    // Footer links come last, so the last best-scoring one is the real one.
    const primary = shown.filter((c) => c.score === best).at(-1);
    for (const { el } of shown) {
      applyStyle(el, el === primary.el ? STYLE_PRIMARY : STYLE_SECONDARY, el === primary.el ? "primary" : "secondary");
    }
  }

  /** Gmail's own "Unsubscribe" next to the sender (from the List-Unsubscribe header). */
  function highlightGmailButton(message) {
    for (const el of message.querySelectorAll("span, a, button, div[role='button']")) {
      if (el.closest(".a3s") || el.hasAttribute(MARK)) continue;
      if (/^unsubscribe$/i.test(textOf(el)) && ![...el.children].some((c) => /^unsubscribe$/i.test(textOf(c)))) {
        applyStyle(el, STYLE_PRIMARY, "gmail");
      }
    }
  }

  function scan() {
    // .a3s is the body of each expanded message in a conversation.
    for (const body of document.querySelectorAll(".a3s")) {
      const length = (body.textContent || "").length;
      if (scanned.get(body) === length) continue;
      scanned.set(body, length);
      highlightBody(body);
      const message = body.closest(".adn") || body.closest("[role='listitem']");
      if (message) highlightGmailButton(message);
    }
  }

  let timer = null;
  function scheduleScan() {
    clearTimeout(timer);
    timer = setTimeout(scan, 250);
  }

  // childList only: our own style changes don't retrigger the observer.
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  scan();
})();
