/** 설정 파일(KEY=값 형식) 편집 — 로컬 설치판의 config.env용 순수 함수 */
/** 설정 파일의 KEY=값 줄을 바꾸거나(주석 아닌 줄) 없으면 끝에 추가한다. 다른 줄과 주석은 그대로 둔다. */
export function updateEnvText(text: string, values: Partial<Record<string, string>>): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === "") lines.pop(); // 마지막 줄바꿈은 끝에서 다시 붙인다
  const done = new Set<string>();
  const out = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m || !(m[1] in values)) return line;
    const key = m[1];
    if (done.has(key)) return line; // 같은 키가 여러 번이면 첫 줄만 바꾼다
    done.add(key);
    return `${key}=${values[key] ?? ""}`;
  });
  const missing = Object.keys(values).filter((k) => !done.has(k));
  if (missing.length) {
    while (out.length && out[out.length - 1] === "") out.pop();
    out.push(...(out.length ? [""] : []), "# ---- 앱 화면에서 저장한 AI 연결 ----", ...missing.map((k) => `${k}=${values[k] ?? ""}`));
  }
  return out.join(eol) + eol;
}
