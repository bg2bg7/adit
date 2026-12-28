export type TomlPrimitive = string | number | boolean;
export type TomlValue = TomlPrimitive | TomlPrimitive[];
export type TomlTable = Record<string, TomlValue>;
export type TomlDocument = Record<string, TomlValue | TomlTable | TomlTable[]>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripComment(line: string): string {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString && ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString && ch === "#") {
      return line.slice(0, i);
    }
  }
  if (inString) {
    throw new SyntaxError(`Unterminated string literal in TOML line: ${line}`);
  }
  return line;
}

function parseQuotedString(raw: string, lineNo: number): string {
  if (!raw.startsWith('"') || !raw.endsWith('"') || raw.length < 2) {
    throw new SyntaxError(`Invalid TOML string at line ${lineNo}: ${raw}`);
  }
  let out = "";
  for (let i = 1; i < raw.length - 1; i++) {
    const ch = raw[i];
    if (ch === "\\") {
      i++;
      const next = raw[i];
      if (next === '"') out += '"';
      else if (next === "\\") out += "\\";
      else if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next === "r") out += "\r";
      else throw new SyntaxError(`Unsupported escape \\${next ?? ""} at line ${lineNo}`);
    } else if (ch !== undefined) {
      out += ch;
    }
  }
  return out;
}

function parsePrimitive(raw: string, lineNo: number): TomlPrimitive {
  const token = raw.trim();
  if (token === "true") return true;
  if (token === "false") return false;
  if (token.startsWith('"')) {
    return parseQuotedString(token, lineNo);
  }
  if (/^[+-]?\d+$/.test(token)) {
    const num = Number.parseInt(token, 10);
    if (!Number.isSafeInteger(num)) {
      throw new SyntaxError(`Integer out of safe range at line ${lineNo}: ${token}`);
    }
    return num;
  }
  throw new SyntaxError(`Unsupported TOML value at line ${lineNo}: ${token}`);
}

function splitArrayItems(inner: string, lineNo: number): string[] {
  const items: string[] = [];
  let current = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (escaped) {
      current += ch ?? "";
      escaped = false;
      continue;
    }
    if (inString && ch === "\\") {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      current += ch;
      continue;
    }
    if (!inString && ch === ",") {
      const trimmed = current.trim();
      if (trimmed.length > 0) items.push(trimmed);
      current = "";
      continue;
    }
    current += ch ?? "";
  }
  if (inString) {
    throw new SyntaxError(`Unterminated string inside TOML array at line ${lineNo}`);
  }
  const trailing = current.trim();
  if (trailing.length > 0) items.push(trailing);
  return items;
}

function parseValue(raw: string, lineNo: number): TomlValue {
  const token = raw.trim();
  if (token.startsWith("[")) {
    if (!token.endsWith("]")) {
      throw new SyntaxError(`Unterminated TOML array at line ${lineNo}: ${token}`);
    }
    const inner = token.slice(1, -1).trim();
    if (inner.length === 0) return [];
    const parts = splitArrayItems(inner, lineNo);
    const parsed = parts.map((p) => parsePrimitive(p, lineNo));
    const firstType = typeof parsed[0];
    for (const item of parsed) {
      if (typeof item !== firstType) {
        throw new SyntaxError(`Heterogeneous TOML array at line ${lineNo}: ${token}`);
      }
    }
    return parsed;
  }
  return parsePrimitive(token, lineNo);
}

function isValidKey(key: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(key);
}

function findEqualsIndex(line: string): number {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString && ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString && ch === "=") {
      return i;
    }
  }
  return -1;
}

export function parseToml(source: string): TomlDocument {
  const doc: TomlDocument = {};
  let currentTable: TomlTable | TomlDocument = doc;
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i] ?? "";
    const stripped = stripComment(rawLine).trim();
    if (stripped.length === 0) continue;

    if (stripped.startsWith("[[") && stripped.endsWith("]]")) {
      const name = stripped.slice(2, -2).trim();
      if (!isValidKey(name)) {
        throw new SyntaxError(`Invalid TOML array-of-tables name at line ${lineNo}: ${name}`);
      }
      const existing = doc[name];
      let arr: TomlTable[];
      if (existing === undefined) {
        arr = [];
        doc[name] = arr;
      } else if (Array.isArray(existing) && existing.every((el) => isPlainRecord(el))) {
        arr = existing;
      } else {
        throw new SyntaxError(`TOML key "${name}" redefined as array-of-tables at line ${lineNo}`);
      }
      const entry: TomlTable = {};
      arr.push(entry);
      currentTable = entry;
      continue;
    }

    if (stripped.startsWith("[") && stripped.endsWith("]")) {
      const name = stripped.slice(1, -1).trim();
      if (!isValidKey(name)) {
        throw new SyntaxError(`Invalid TOML table name at line ${lineNo}: ${name}`);
      }
      if (name in doc) {
        throw new SyntaxError(`Duplicate TOML table "${name}" at line ${lineNo}`);
      }
      const table: TomlTable = {};
      doc[name] = table;
      currentTable = table;
      continue;
    }

    const eqIdx = findEqualsIndex(stripped);
    if (eqIdx === -1) {
      throw new SyntaxError(`Expected key = value in TOML at line ${lineNo}: ${stripped}`);
    }
    const key = stripped.slice(0, eqIdx).trim();
    const rhs = stripped.slice(eqIdx + 1).trim();
    if (!isValidKey(key)) {
      throw new SyntaxError(`Invalid TOML key "${key}" at line ${lineNo}`);
    }
    if (key in currentTable) {
      throw new SyntaxError(`Duplicate TOML key "${key}" at line ${lineNo}`);
    }
    const value = parseValue(rhs, lineNo);
    currentTable[key] = value;
  }

  return doc;
}
