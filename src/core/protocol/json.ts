/**
 * Check the original JSON for duplicate object keys, including escaped
 * spellings that decode to the same name. Integer mode also rejects
 * fractional and exponent tokens before rounding can disguise them.
 * Callers still need JSON.parse to validate the complete document syntax.
 */
export function uniqueFields(raw: string, numbers: "all" | "integers" = "all"): boolean {
  const stack: Array<Set<string> | null> = [];
  /*
   * An export may contain a single long base64 literal. Scan linearly without making a
   * second large copy of string values.
   */
  for (let index = 0; index < raw.length; index++) {
    const token = raw[index];
    /*
     * Diagnostic numbers must be integers on the wire. Skip quoted content so versions, dates
     * and numeric property names cannot influence this check.
     */
    if (
      numbers === "integers" &&
      (token === "." || token === "e" || token === "E") &&
      /[0-9]/.test(raw[index - 1] ?? "")
    ) {
      return false;
    }
    if (token === "{" || token === "[") {
      stack.push(token === "{" ? new Set() : null);
      if (stack.length >= 32) {
        return false;
      }
    } else if (token === "}" || token === "]") {
      stack.pop();
    } else if (token === '"') {
      const start = index;
      index++;
      while (index < raw.length && raw[index] !== '"') {
        if (raw[index] === "\\") {
          index++;
        }
        index++;
      }
      if (index >= raw.length) {
        return false;
      }
      let next = index + 1;
      while (next < raw.length && raw.charCodeAt(next) <= 32) {
        next++;
      }
      if (raw[next] !== ":") {
        continue;
      }
      const keys = stack.at(-1);
      const key: string = JSON.parse(raw.slice(start, index + 1));
      if (!keys || keys.has(key)) {
        return false;
      }
      keys.add(key);
    }
  }
  return stack.length === 0;
}
