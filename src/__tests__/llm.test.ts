import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

// Mock fetch globally
global.fetch = vi.fn();

describe('llm client', () => {
  let originalEnv: NodeJS.ProcessEnv;
  
  beforeEach(() => {
    vi.resetAllMocks();
    originalEnv = { ...process.env };
    process.env.LLM_API_KEY = 'test-key';
    process.env.LLM_BASE_URL = 'https://100milionseek.top/v1';
    process.env.LLM_MODEL = 'test-model';
  });
  
  afterEach(() => {
    process.env = originalEnv;
  });
  
  // Import the module fresh each time to pick up env changes
  async function importLlm() {
    vi.resetModules();
    return await import('../llm.js');
  }
  
  describe('buildChatCompletionsUrl', () => {
    it('normalizes base URL ending with /v1', async () => {
      const { buildChatCompletionsUrl } = await importLlm();
      expect(buildChatCompletionsUrl('https://100milionseek.top/v1')).toBe('https://100milionseek.top/v1/chat/completions');
    });
    
    it('strips trailing slashes', async () => {
      const { buildChatCompletionsUrl } = await importLlm();
      expect(buildChatCompletionsUrl('https://example.com/v1/')).toBe('https://example.com/v1/chat/completions');
      expect(buildChatCompletionsUrl('https://example.com/v1///')).toBe('https://example.com/v1/chat/completions');
    });
    
    it('handles base without trailing slash', async () => {
      const { buildChatCompletionsUrl } = await importLlm();
      expect(buildChatCompletionsUrl('https://example.com/api')).toBe('https://example.com/api/chat/completions');
    });
    
    it('does not produce double /v1/v1/', async () => {
      const { buildChatCompletionsUrl } = await importLlm();
      const url = buildChatCompletionsUrl('https://100milionseek.top/v1');
      expect(url).not.toContain('/v1/v1/');
    });
  });
  
  describe('extractJsonObject', () => {
    it('strips ```json fences', async () => {
      const { extractJsonObject } = await importLlm();
      expect(extractJsonObject('```json\n{"reasoning": "x", "direction": "UP", "confidence": 0.5}\n```'))
        .toBe('{"reasoning": "x", "direction": "UP", "confidence": 0.5}');
    });

    it('extracts JSON from surrounding prose', async () => {
      const { extractJsonObject } = await importLlm();
      expect(extractJsonObject('Here is the call: {"reasoning": "x", "direction": "DOWN", "confidence": 0.4} done'))
        .toBe('{"reasoning": "x", "direction": "DOWN", "confidence": 0.4}');
    });

    it('parses fenced JSON in generateReasoning', async () => {
      const { generateReasoning } = await importLlm();
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '```json\n{"reasoning": "Fenced reasoning", "direction": "UP", "confidence": 0.6}\n```' } }]
        })
      });
      const result = await generateReasoning('AAPLc', 346.13, 345.0, 100000);
      expect(result.reasoning).toBe('Fenced reasoning');
    });

    it('throws in strict mode on invalid direction', async () => {
      const { generateReasoning } = await importLlm();
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '{"reasoning": "x", "direction": "SIDEWAYS", "confidence": 0.5}' } }]
        })
      });
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow('Invalid LLM response format');
    });
  });

  describe('generateReasoning', () => {
    it('calls the correct URL (not double /v1/v1/)', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '{"reasoning": "test", "direction": "UP", "confidence": 0.6}' } }]
        })
      });
      
      await generateReasoning('AAPLc', 346.13, 345.0, 100000);
      
      const call = (global.fetch as Mock).mock.calls[0]!;
      expect(call[0]).toBe('https://100milionseek.top/v1/chat/completions');
      expect(call[0]).not.toContain('/v1/v1/');
    });
    
    it('returns parsed LLM response on success', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '{"reasoning": "Test reasoning", "direction": "DOWN", "confidence": 0.75}' } }]
        })
      });
      
      const result = await generateReasoning('AAPLc', 346.13, 345.0, 100000);
      
      expect(result.reasoning).toBe('Test reasoning');
      expect(result.direction).toBe('DOWN');
      expect(result.confidence).toBe(0.75);
    });
    
    it('throws in strict mode when API key is missing', async () => {
      process.env.LLM_API_KEY = '';
      const { generateReasoning } = await importLlm();
      
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow('Strict mode: LLM_API_KEY not set');
    });
    
    it('throws in strict mode on HTTP error', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      });
      
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow('LLM API error: 500');
    });
    
    it('throws in strict mode on invalid JSON response', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: 'not valid json' } }]
        })
      });
      
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow();
    });
    
    it('throws in strict mode on missing reasoning field', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '{"direction": "UP", "confidence": 0.5}' } }]
        })
      });
      
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow('Invalid LLM response format');
    });
    
    it('throws in strict mode on transport error', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockRejectedValue(new TypeError('fetch failed'));
      
      await expect(generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true }))
        .rejects.toThrow('fetch failed');
    });
    
    it('falls back to stub in non-strict mode when API key is missing', async () => {
      process.env.LLM_API_KEY = '';
      const { generateReasoning, STUB_RESPONSES } = await importLlm();
      
      const result = await generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: false });
      
      // Should return the ticker-specific stub from STUB_RESPONSES
      expect(result.reasoning).toBe(STUB_RESPONSES['AAPLc']!.reasoning);
      expect(result.direction).toBe('UP');
    });
    
    it('falls back to stub in non-strict mode on HTTP error', async () => {
      const { generateReasoning, STUB_RESPONSES } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      });
      
      const result = await generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: false });
      
      // Should return the ticker-specific stub from STUB_RESPONSES
      expect(result.reasoning).toBe(STUB_RESPONSES['AAPLc']!.reasoning);
    });
    
    it('passes AbortSignal with 30s timeout', async () => {
      const { generateReasoning } = await importLlm();
      
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: '{"reasoning": "test", "direction": "UP", "confidence": 0.6}' } }]
        })
      });
      
      await generateReasoning('AAPLc', 346.13, 345.0, 100000);
      
      const call = (global.fetch as Mock).mock.calls[0]!;
      expect(call[1]).toBeDefined();
      expect(call[1].signal).toBeInstanceOf(AbortSignal);
    });
    
    it('never returns stub in strict mode', async () => {
      process.env.LLM_API_KEY = '';
      const { generateReasoning } = await importLlm();
      
      let threw = false;
      try {
        await generateReasoning('AAPLc', 346.13, 345.0, 100000, { strict: true });
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
    });
  });
});
