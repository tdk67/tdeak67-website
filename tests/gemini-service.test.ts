import { describe, it, expect, vi, afterEach } from 'vitest';
import { sendMessageToGemini, ChatServiceError } from '../services/geminiService';

function makeStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index++]));
      } else {
        controller.close();
      }
    },
  });
}

describe('geminiService NDJSON streaming', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reassembles NDJSON frames split mid-JSON across multiple chunks', async () => {
    const stream = makeStream([
      '{"t":"Hello ',
      'world"}\n{"t":"!"',
      '}\n',
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }))
    );

    const parts: string[] = [];
    for await (const chunk of sendMessageToGemini('Hi')) {
      parts.push(chunk);
    }
    expect(parts.join('')).toBe('Hello world!');
  });

  it('throws ChatServiceError when a mid-stream NDJSON error frame arrives', async () => {
    const stream = makeStream([
      '{"t":"Partial"}\n',
      '{"error":"The AI stream was interrupted. Please try again."}\n',
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }))
    );

    const parts: string[] = [];
    await expect(async () => {
      for await (const chunk of sendMessageToGemini('Hi')) {
        parts.push(chunk);
      }
    }).rejects.toThrowError(ChatServiceError);
    expect(parts).toEqual(['Partial']);
  });
});
