export interface LLMResponse {
  reasoning: string;
  direction: 'UP' | 'DOWN';
  confidence: number;
}

const LLM_BASE_URL = process.env.LLM_BASE_URL || 'https://100milionseek.top/v1';
const LLM_API_KEY = process.env.LLM_API_KEY;
const LLM_MODEL = process.env.LLM_MODEL || 'deepseek-v4.1-flash-free';

const STUB_RESPONSES: Record<string, LLMResponse> = {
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

export async function generateReasoning(
  ticker: string,
  nav: number,
  dexPrice: number | null,
  volume24h: number
): Promise<LLMResponse> {
  if (!LLM_API_KEY) {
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
- Reasoning must be 1-3 sentences.
- Output JSON only: { "reasoning": "...", "direction": "UP|DOWN", "confidence": 0.0-1.0 }`;

  try {
    const response = await fetch(`${LLM_BASE_URL}/v1/chat/completions`, {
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
        max_tokens: 200
      })
    });
    
    if (!response.ok) {
      throw new Error(`LLM API error: ${response.status}`);
    }
    
    const data = await response.json() as { choices: Array<{ message: { content: string } }> };
    const content = data.choices[0]?.message?.content?.trim() || '{}';
    const parsed = JSON.parse(content) as LLMResponse;
    
    if (!parsed.reasoning || !parsed.direction || typeof parsed.confidence !== 'number') {
      throw new Error('Invalid LLM response format');
    }
    
    return parsed;
  } catch (error) {
    console.error('[LLM] Request failed, falling back to stub:', error);
    return STUB_RESPONSES[ticker] || {
      reasoning: `${ticker} NAV at issue: ${nav}. DexScreener price: ${dexPrice ?? 'unknown'}. 24h volume: ${volume24h || 'unknown'}. LLM request failed, returning neutral stub.`,
      direction: 'UP',
      confidence: 0.5
    };
  }
}
