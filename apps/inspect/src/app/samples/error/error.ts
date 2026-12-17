/**
 * Extracts the exception type from an error message written as
 * `repr(exception)`, e.g. `RuntimeError('boom')`. Returns "Error" for any
 * other message, since inspect_ai stores `exception.message` when present.
 */
export const errorType = (message?: string | null): string =>
  /^([A-Za-z_][\w.]*)\(/.exec(message ?? "")?.[1] ?? "Error";

/**
 * One-line form of an error message: `Type: detail` for a
 * `repr(exception)` message, the type alone when it carries no detail,
 * and any other message unchanged.
 */
export const errorLine = (message?: string | null): string => {
  const text = (message ?? "").trim();
  const match = /^([A-Za-z_][\w.]*)\((.*)\)$/s.exec(text);
  if (!match) return text || "Error";
  const [, type = "Error", args = ""] = match;
  const quoted = /^(['"])((?:\\.|(?!\1)[^\\])*)\1$/s.exec(args);
  const detail = (quoted?.[2] ?? args).trim();
  return detail ? `${type}: ${detail}` : type;
};
