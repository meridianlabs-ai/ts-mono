const regexEscapeChar = (ch: string): string =>
  ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Translate a SQL LIKE pattern (`%` = any, `_` = one char, `\` escapes the
 *  next char) to a RegExp. A trailing lone `\` matches a literal backslash.
 *  `%` and `_` match newlines too, and `_` one code point, as in SQL. */
export const likeToRegExp = (
  pattern: string,
  caseInsensitive: boolean
): RegExp => {
  let out = "";
  let escaped = false;
  for (const ch of pattern) {
    if (escaped) {
      out += regexEscapeChar(ch);
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === "%") {
      out += ".*";
    } else if (ch === "_") {
      out += ".";
    } else {
      out += regexEscapeChar(ch);
    }
  }
  if (escaped) out += regexEscapeChar("\\");
  return new RegExp(`^${out}$`, caseInsensitive ? "isu" : "su");
};
