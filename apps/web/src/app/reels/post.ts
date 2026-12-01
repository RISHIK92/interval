// The feed's writes (views, answers, quiz cards): JSON, sent even while the page is
// being left (a reel's last view).
export async function postJson(path: string, body: unknown): Promise<Response> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${String(res.status)}`);
  return res;
}
