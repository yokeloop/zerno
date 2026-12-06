// Cut tokens and keys out of any text that may reach the terminal.

export function redact(text: string, secrets: string[] = []): string {
  let out = text.replace(/(access_token=)[^&\s"']+/g, "$1<скрыто>");
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("<скрыто>");
  return out;
}
