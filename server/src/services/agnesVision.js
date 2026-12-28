// Shared by single-photo inspection and two-photo comparison.
export async function visionJson({ base, key, model, messages, send, timeout }) {
  const response = await send(base.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: 0, messages,
      ...(model === 'agnes-3.0-flash' ? {} : { response_format: { type: 'json_object' } }),
    }),
  });
  if (!response.ok) throw new Error('Agnes HTTP ' + response.status);
  const content = (await response.json()).choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Missing Agnes response');
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(content);
  return JSON.parse(fenced?.[1] ?? content);
}
