export interface LLMResponse {
  reasoning: string;
  direction: 'UP' | 'DOWN';
  confidence: number;
}

const LLM_BASE_URL = process.env.LLM_BASE_URL || 'https://100milionseek.top/v1';
const LLM_API_KEY = process.env.LLM_API_KEY;
const LLM_MODEL = process.env.LLM_MODEL || 'deepseek-v4.1-flash-free';

// Normalize base URL: strip trailing slashes, then append /chat/completions.
// Default base ends with /v1, so result is https://100milionseek.top/v1/chat/completions
export function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  return `${normalized}/chat/completions`;
}

// Models sometimes wrap JSON in ```json fences or add prose around it.
// Extract the first {...} object; a truncated object still throws on parse.
export function extractJsonObject(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  const inner = (fenced?.[1] ?? content).trim();
  const start = inner.indexOf('{');
  const end = inner.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return inner;
  return inner.slice(start, end + 1);
}

export const STUB_RESPONSES: Record<string, LLMResponse> = {
  'AAPLc': {
    reasoning: 'AAPLc NAV at issue: 346.13. DexScreener price: unknown. 24h volume: unknown. Based on recent momentum and earnings trajectory, leaning UP with low confidence.',
    direction: 'UP',
    confidence: 0.55
  },
  'NVDAc': {
    reasoning: 'NVDAc NAV at issue: 134.08. DexScreener price: unknown. 24h volume: unknown. AI demand tailwind supports UP but valuation stretched.',
    direction: 'UP',
    confidence: 0.52
  },
  'METAc': {
    reasoning: 'METAc NAV at issue: 617.81. DexScreener price: unknown. 24h volume: unknown. Ad revenue recovery suggests UP with moderate confidence.',
    direction: 'UP',
    confidence: 0.58
  },
  'GOOGLc': {
    reasoning: 'GOOGLc NAV at issue: 282.32. DexScreener price: unknown. 24h volume: unknown. Search dominance and cloud growth point UP.',
    direction: 'UP',
    confidence: 0.53
  }
};

export interface GenerateReasoningOptions {
  strict?: boolean;
}

export async function generateReasoning(
  ticker: string,
  nav: number,
  dexPrice: number | null,
  volume24h: number,
  options: GenerateReasoningOptions = {}
): Promise<LLMResponse> {
  const { strict = false } = options;

  if (!LLM_API_KEY) {
    if (strict) {
      throw new Error('[LLM] Strict mode: LLM_API_KEY not set');
    }
    console.warn('[LLM] No API key set, using stub response');
    return STUB_RESPONSES[ticker] || {
      reasoning: `${ticker} NAV at issue: ${nav}. DexScreener price: ${dexPrice ?? 'unknown'}. 24h volume: ${volume24h || 'unknown'}. No LLM key configured, returning neutral stub.`,
      direction: 'UP',
      confidence: 0.5
    };
  }
  
  const prompt = `You are a financial research agent. Analyze the following data for ${ticker} (Coinbase tokenized stock on Base) and provide a 24-hour directional call (UP or DOWN) with confidence 0-1 and reasoning (1-3 sentences).

Data:
- Chainlink NAV (total return, 8 decimals): ${nav}
- DEX price (DexScreener): ${dexPrice !== null ? dexPrice : 'unknown'}
- 24h volume (DEX): ${volume24h || 'unknown'}

Rules:
- Only quote numbers from the data above. Write "unknown" for any missing data point, never 0 or invented values.
- Your reasoning MUST include the exact NAV value as given above.
- Reasoning must be 1-3 sentences.
- Output JSON only: { "reasoning": "...", "direction": "UP|DOWN", "confidence": 0.0-1.0 }`;

  try {
    const url = buildChatCompletionsUrl(LLM_BASE_URL);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [
          { role: 'system', content: 'You are a financial research agent. Output JSON only.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.3,
        max_tokens: 400
      }),
      signal: AbortSignal.timeout(30000)
    });
    
    if (!response.ok) {
      throw new Error(`LLM API error: ${response.status}`);
    }
    
    const data = await response.json() as { choices: Array<{ message: { content: string } }> };
    const content = extractJsonObject(data.choices[0]?.message?.content?.trim() || '');
    const parsed = JSON.parse(content) as LLMResponse;
    
    if (!parsed.reasoning || (parsed.direction !== 'UP' && parsed.direction !== 'DOWN') || typeof parsed.confidence !== 'number' || parsed.confidence < 0 || parsed.confidence > 1) {
      throw new Error('Invalid LLM response format');
    }
    
    return parsed;
  } catch (error) {
    if (strict) {
      throw error instanceof Error ? error : new Error(`LLM request failed: ${String(error)}`);
    }
    console.error('[LLM] Request failed, falling back to stub:', error);
    return STUB_RESPONSES[ticker] || {
      reasoning: `${ticker} NAV at issue: ${nav}. DexScreener price: ${dexPrice ?? 'unknown'}. 24h volume: ${volume24h || 'unknown'}. LLM request failed, returning neutral stub.`,
      direction: 'UP',
      confidence: 0.5
    };
  }
}
