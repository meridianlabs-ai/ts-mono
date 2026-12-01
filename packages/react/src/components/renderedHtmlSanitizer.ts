import createDOMPurify, {
  type Config,
  type DOMPurify as DOMPurifyInstance,
  type UponSanitizeAttributeHookEvent,
} from "dompurify";

import { canonicalImageSource } from "@tsmono/util";

import { escapeHtmlCharacters } from "./markdownText";

const FORBIDDEN_TAGS = [
  "animate",
  "animatemotion",
  "animatetransform",
  "audio",
  "base",
  "button",
  "discard",
  "embed",
  "foreignobject",
  "form",
  "iframe",
  "image",
  "input",
  "link",
  "meta",
  "mpath",
  "object",
  "picture",
  "script",
  "select",
  "set",
  "source",
  // DOMPurify allows <style> by default; MathJax's rules come from the
  // viewer's own mathjax.css, and the CSP forbids inline <style> anyway.
  "style",
  "textarea",
  "track",
  "video",
];

const MATHJAX_TAGS = ["mjx-assistive-mml", "mjx-container"];

const MATHJAX_ATTRS = [
  "display",
  "focusable",
  "jax",
  "justify",
  "role",
  "unselectable",
  "width",
];

const URL_ATTRIBUTES = new Set([
  "action",
  "formaction",
  "href",
  "poster",
  "src",
  "xlink:href",
]);

// SVG presentation attributes whose CSS value can fetch a resource (url(),
// image-set()). Log content reaches them too (\color, mathbackground).
const PAINT_ATTRIBUTES = new Set([
  "clip-path",
  "fill",
  "filter",
  "marker-end",
  "marker-mid",
  "marker-start",
  "mask",
  "stroke",
]);

// Browsers and jsdom enumerate a parsed shorthand as its longhands, so each
// allowlist below names the longhands too.
const BOX_EDGES = ["top", "right", "bottom", "left"];
const BOX_LONGHANDS = [
  "overflow-x",
  "overflow-y",
  ...BOX_EDGES.flatMap((edge) => [
    `margin-${edge}`,
    `padding-${edge}`,
    `border-${edge}-color`,
    `border-${edge}-style`,
    `border-${edge}-width`,
  ]),
];

// Inline styles reach the sanitizer from log content (TeX \style{}, any
// raw-HTML producer), so they may not take an element out of normal flow or
// paint beyond its box: no `position` (even `relative` paints above the text
// that follows a zero-height parent), no insets, no box-shadow, and
// isSafeStyleValue further limits `margin`. MathJax's container gets its
// `position: relative` from the viewer-owned stylesheet instead.
const INLINE_STYLE_PROPERTIES = new Set([
  ...BOX_LONGHANDS,
  "-khtml-user-select",
  "-moz-user-select",
  "-ms-user-select",
  "-webkit-touch-callout",
  "-webkit-user-select",
  "background-color",
  "border",
  "clip",
  "color",
  "direction",
  "display",
  "fill",
  "font-family",
  "font-size",
  "height",
  "line-height",
  "margin",
  "min-height",
  "min-width",
  "overflow",
  "padding",
  "stroke",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-width",
  "text-align",
  "user-select",
  "vertical-align",
  "width",
]);

// Any other function (url, image-set, image, src, expression, ...) can load a
// resource or run code; allowlisting is what makes escape spellings moot.
// calc(), var() and the newer colour functions are deliberately absent: MathJax
// emits none, and they add nothing a log author needs.
const SAFE_CSS_FUNCTIONS = new Set(["hsl", "hsla", "rect", "rgb", "rgba"]);

const UNSAFE_CSS_PATTERN =
  /@import|behavior\s*:|binding\s*:|expression\s*\(|javascript\s*:|vbscript\s*:|url\s*\(/i;

// Backslashes are CSS escapes the tokenizer decodes but a text match does not
// (`\75rl(` is `url(`); `@` starts an at-rule; `<` is markup. MathJax emits none.
const RAW_CSS_REJECT_PATTERN = /[\\@<]/;

const PURIFY_CONFIG: Config = {
  ADD_ATTR: [...MATHJAX_ATTRS, "target"],
  // Redundant today — `img` is already in DOMPurify's DEFAULT_DATA_URI_TAGS —
  // but stated explicitly so a change to that default cannot silently break
  // inline images. It grants no safety of its own: `safeImgSrc` is the gate.
  ADD_DATA_URI_TAGS: ["img"],
  ADD_TAGS: MATHJAX_TAGS,
  ALLOW_DATA_ATTR: true,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  // `overflow` is SVG's presentation attribute; `visible` lets a 1x1 SVG paint
  // its shapes anywhere. MathJax sets overflow through CSS only. `background`
  // fetches its image on table elements as soon as they render, and the
  // dangerous value is an ordinary https URL, so no URL check would help.
  FORBID_ATTR: ["background", "overflow", "srcdoc", "srcset"],
  FORBID_TAGS: FORBIDDEN_TAGS,
  USE_PROFILES: { html: true, mathMl: true, svg: true },
};

let purify: DOMPurifyInstance | undefined;
let hooksInstalled = false;

export const sanitizeRenderedHtml = (html: string): string => {
  if (!html) {
    return html;
  }

  const purifier = getPurify();
  if (!purifier) {
    return escapeHtmlCharacters(html);
  }

  return purifier.sanitize(html, PURIFY_CONFIG);
};

const getPurify = (): DOMPurifyInstance | undefined => {
  if (typeof window === "undefined") {
    return undefined;
  }

  if (!purify) {
    purify = createDOMPurify(window);
  }

  installHooks(purify);
  return purify;
};

const installHooks = (purify: DOMPurifyInstance): void => {
  if (hooksInstalled) {
    return;
  }
  hooksInstalled = true;

  purify.addHook("uponSanitizeAttribute", (node, hookEvent) => {
    if (hookEvent.attrName === "style") {
      // The accessible copy must stay clipped; inline !important could
      // override even the viewer-owned stylesheet's clipping rule.
      if (node.tagName.toLowerCase() === "mjx-assistive-mml") {
        hookEvent.keepAttr = false;
        node.removeAttribute("style");
        return;
      }
      sanitizeStyleAttributeHook(node, hookEvent);
      return;
    }

    // Any other element that keeps a src (MathML's mglyph) may fetch it.
    if (hookEvent.attrName === "src") {
      const canonical = isImgElement(node)
        ? safeImgSrc(hookEvent.attrValue)
        : undefined;
      if (canonical === undefined) {
        hookEvent.keepAttr = false;
        node.removeAttribute(hookEvent.attrName);
      } else {
        hookEvent.attrValue = canonical;
      }
      return;
    }

    // A link fetches its href only on a click. An SVG reference (pattern,
    // gradient, textPath) can fetch as soon as it renders, so it must point
    // into the document.
    if (
      (hookEvent.attrName === "href" || hookEvent.attrName === "xlink:href") &&
      node.localName !== "a" &&
      !hookEvent.attrValue.trim().startsWith("#")
    ) {
      hookEvent.keepAttr = false;
      node.removeAttribute(hookEvent.attrName);
      return;
    }

    if (
      (URL_ATTRIBUTES.has(hookEvent.attrName) &&
        !isSafeUrlAttribute(hookEvent.attrValue)) ||
      (PAINT_ATTRIBUTES.has(hookEvent.attrName) &&
        !isSafePaintValue(hookEvent.attrName, hookEvent.attrValue))
    ) {
      hookEvent.keepAttr = false;
      node.removeAttribute(hookEvent.attrName);
    }
  });

  purify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) {
      return;
    }

    // Catches every route to a src-less img — rejected above, stripped by
    // DOMPurify's own checks, or never present — all of which would otherwise
    // ship a broken-image placeholder.
    if (isImgElement(node)) {
      if (safeImgSrc(node.getAttribute("src") ?? "") === undefined) {
        node.remove();
      }
      return;
    }

    if (
      node.tagName.toLowerCase() === "a" &&
      node.getAttribute("target")?.toLowerCase() === "_blank"
    ) {
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
};

const sanitizeStyleAttributeHook = (
  node: Element,
  hookEvent: UponSanitizeAttributeHookEvent
): void => {
  const safeStyle = sanitizeStyleAttribute(hookEvent.attrValue);
  if (safeStyle) {
    hookEvent.attrValue = safeStyle;
  } else {
    hookEvent.keepAttr = false;
    node.removeAttribute(hookEvent.attrName);
  }
};

const isImgElement = (node: Element): boolean =>
  node.tagName.toLowerCase() === "img";

/**
 * A remote src is not unsafe by protocol, but fetching it leaks a request to an
 * attacker-chosen host, so an img src is limited to inline raster data.
 *
 * Returns the value to keep, so the attribute that lands in the DOM is the one
 * that was validated.
 */
const safeImgSrc = (value: string): string | undefined => {
  if (/[<>"'`]/.test(value.trim())) {
    return undefined;
  }
  return canonicalImageSource(value);
};

// CSS whitespace only: JS `\s` also takes NBSP and friends, which CSS keeps
// in the URL, turning `url(\u00a0#x)` into a relative fetch.
const LOCAL_URL_REFERENCE =
  /url\([ \t\n\r\f]*(['"]?)#[-\w]*\1[ \t\n\r\f]*\)/gi;

/** Inline styles' allowlist, plus same-document `url(#id)` references. */
const isSafePaintValue = (attribute: string, value: string): boolean =>
  isSafeStyleValue(attribute, value.replace(LOCAL_URL_REFERENCE, ""));

const isSafeUrlAttribute = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }

  if (/[<>"'`]/.test(trimmed)) {
    return false;
  }

  const normalized = Array.from(trimmed)
    .filter((char) => {
      const charCode = char.charCodeAt(0);
      return charCode > 0x1f && charCode !== 0x7f && !/\s/.test(char);
    })
    .join("");

  if (/^data:/i.test(normalized)) {
    return false;
  }

  return !/^(?:javascript|vbscript):/i.test(normalized);
};

const sanitizeStyleAttribute = (style: string): string => {
  if (
    !style ||
    UNSAFE_CSS_PATTERN.test(style) ||
    RAW_CSS_REJECT_PATTERN.test(style)
  ) {
    return "";
  }

  const scratch = document.createElement("span");
  scratch.setAttribute("style", style);
  return safeDeclarations(scratch.style).join(" ");
};

// Firefox and jsdom 31 enumerate vertical-align as longhands; jsdom 31 also does text-align.
const ENUMERATED_AS_LONGHANDS = ["text-align", "vertical-align"];

const declaredProperties = (style: CSSStyleDeclaration): Set<string> => {
  const properties = new Set(Array.from(style, (p) => p.toLowerCase()));
  for (const shorthand of ENUMERATED_AS_LONGHANDS) {
    if (style.getPropertyValue(shorthand)) {
      properties.add(shorthand);
    }
  }
  return properties;
};

const safeDeclarations = (style: CSSStyleDeclaration): string[] => {
  const declarations: string[] = [];
  for (const property of declaredProperties(style)) {
    const value = style.getPropertyValue(property);
    if (
      !INLINE_STYLE_PROPERTIES.has(property) ||
      !value ||
      !isSafeStyleValue(property, value)
    ) {
      continue;
    }
    const priority = style.getPropertyPriority(property);
    declarations.push(
      `${property}: ${value}${priority ? ` !${priority}` : ""};`
    );
  }
  return declarations;
};

const isSafeStyleValue = (property: string, value: string): boolean => {
  if (UNSAFE_CSS_PATTERN.test(value) || RAW_CSS_REJECT_PATTERN.test(value)) {
    return false;
  }
  // The lookbehind starts each match at a name's first character, so a long
  // name with no `(` is scanned once rather than from every offset.
  for (const call of value.matchAll(/(?<![-\w])([-\w]*)\s*\(/g)) {
    if (!SAFE_CSS_FUNCTIONS.has((call[1] ?? "").toLowerCase())) {
      return false;
    }
  }
  // A negative margin pulls the box over neighbouring content while staying
  // in normal flow.
  if (property.startsWith("overflow") && /\bvisible\b/.test(value)) {
    return false;
  }
  if (property.startsWith("margin") && /(?:^|\s)-/.test(value)) {
    return false;
  }
  return true;
};
