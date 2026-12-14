// Vercel Serverless Function (Node.js Fluid Compute, Web API Request/Response)
// Keeps GEMINI_API_KEY hidden on the server so both phones can chat securely without re-entering keys.

export async function GET(): Promise<Response> {
  return Response.json({
    configured: Boolean(process.env.GEMINI_API_KEY),
  });
}

export async function POST(request: Request): Promise<Response> {
  const serverKey = process.env.GEMINI_API_KEY;
  if (!serverKey) {
    return Response.json(
      { error: '伺服器尚未設定 GEMINI_API_KEY 環境變數' },
      { status: 503 }
    );
  }

  try {
    const body = (await request.json()) as {
      model?: string;
      systemText?: string;
      contents?: unknown[];
      useWebSearch?: boolean;
    };

    const model = body.model || 'gemini-3.5-flash-lite';
    const payload: Record<string, unknown> = {
      systemInstruction: body.systemText
        ? { parts: [{ text: body.systemText }] }
        : undefined,
      contents: body.contents || [],
      generationConfig: {
        temperature: 0.72,
        maxOutputTokens: 480,
      },
    };
    if (body.useWebSearch !== false) {
      payload.tools = [{ google_search: {} }];
    }

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(serverKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return Response.json(
        { error: data?.error?.message || `Gemini API HTTP ${upstream.status}` },
        { status: upstream.status }
      );
    }

    return Response.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Server proxy error';
    return Response.json({ error: message }, { status: 500 });
  }
}
