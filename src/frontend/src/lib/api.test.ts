import { describe, expect, it, vi } from 'vitest';
import { streamChatReply } from './api';
import { streamingResponse } from '@/test/stream';

function mockFetch(response: Response) {
  const fn = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('streamChatReply', () => {
  it('passes each chunk to onToken in order', async () => {
    mockFetch(streamingResponse(['Elementary, ', 'my dear ', 'Watson.']));
    const tokens: string[] = [];

    await streamChatReply('s1', [], 'hi', (t) => tokens.push(t));

    expect(tokens.join('')).toBe('Elementary, my dear Watson.');
    expect(tokens).toHaveLength(3);
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const bytes = new TextEncoder().encode('café'); // é is two bytes
    const split = bytes.length - 1;
    mockFetch(streamingResponse([bytes.slice(0, split), bytes.slice(split)]));
    let text = '';

    await streamChatReply('s1', [], 'hi', (t) => (text += t));

    expect(text).toBe('café');
  });

  it('posts the history and message as JSON to the URL-encoded story endpoint', async () => {
    const fetchMock = mockFetch(streamingResponse(['ok']));
    const history = [{ role: 'user' as const, content: 'earlier' }];
    const controller = new AbortController();

    await streamChatReply('a b/c', history, 'now', () => {}, controller.signal);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/stories/a%20b%2Fc/chat');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ history, message: 'now' });
    expect(init.signal).toBe(controller.signal);
  });

  it('throws the server response text on a non-OK status', async () => {
    mockFetch(new Response('Assistant is unavailable.', { status: 503 }));

    await expect(streamChatReply('s1', [], 'hi', () => {})).rejects.toThrow(
      'Assistant is unavailable.',
    );
  });

  it('falls back to a status message when the error body is empty', async () => {
    mockFetch(new Response('', { status: 500 }));

    await expect(streamChatReply('s1', [], 'hi', () => {})).rejects.toThrow('Chat failed (500).');
  });

  it('throws when the response has no body', async () => {
    mockFetch(new Response(null, { status: 200 }));

    await expect(streamChatReply('s1', [], 'hi', () => {})).rejects.toThrow(
      'Chat response had no body.',
    );
  });
});
