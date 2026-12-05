// The landing's preloader plays once per browser session (owner, 2026-12-05). Run inline
// before the preloader is painted: a later visit in the session adds a style that hides
// it and lets the content in without its 5-second wait (.d0 to .d5 in landing.css).
// Without sessionStorage (blocked by the browser), the preloader simply plays.
const SKIP =
  ".landing .pre{display:none}" +
  [0, 1, 2, 3, 4, 5]
    .map((i) => `.landing .d${String(i)}{animation-delay:${String(i * 0.12)}s}`)
    .join("");

export const INTRO_ONCE = `(function(){var k="iv_landing_intro";var seen;
try{seen=sessionStorage.getItem(k)!==null;sessionStorage.setItem(k,"1")}catch(e){return}
if(!seen)return;var s=document.createElement("style");s.textContent=${JSON.stringify(SKIP)};
document.head.appendChild(s)})();`;
