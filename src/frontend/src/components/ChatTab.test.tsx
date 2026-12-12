import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChatTab } from './ChatTab';
import type { ChatMessage } from '@/types/chat';
import { pendingStreamingResponse, streamingResponse } from '@/test/stream';

function Harness({ initial = [] }: { initial?: ChatMessage[] }) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  return <ChatTab storyId="s1" messages={messages} onMessagesChange={setMessages} />;
}

const input = () => screen.getByPlaceholderText('Ask Watson…');
const sendButton = () => screen.getByRole('button', { name: 'Send message' });

describe('ChatTab', () => {
  it('shows the user message and fills the assistant reply from the stream', async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamingResponse(['The game ', 'is afoot.']));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'Who did it?');
    await user.click(sendButton());

    expect(await screen.findByText('The game is afoot.')).toBeInTheDocument();
    expect(screen.getByText('Who did it?')).toBeInTheDocument();
    expect(input()).toHaveValue('');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      history: [],
      message: 'Who did it?',
    });
  });

  it('sends prior messages as history', async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamingResponse(['ok']));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const earlier: ChatMessage[] = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply' },
    ];
    render(<Harness initial={earlier} />);

    await user.type(input(), 'second');
    await user.click(sendButton());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).history).toEqual(earlier);
  });

  it('sends on Enter but not on Shift+Enter', async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamingResponse(['ok']));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'line one{Shift>}{Enter}{/Shift}line two');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(input()).toHaveValue('line one\nline two');

    await user.type(input(), '{Enter}');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('does not send blank input', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<Harness />);

    expect(sendButton()).toBeDisabled();
    await user.type(input(), '   {Enter}');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('disables input and send while streaming, then re-enables', async () => {
    const { response, release } = pendingStreamingResponse('Thinking');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'hello');
    await user.click(sendButton());

    expect(await screen.findByText('Thinking')).toBeInTheDocument();
    expect(input()).toBeDisabled();
    expect(sendButton()).toBeDisabled();

    release();
    await waitFor(() => expect(input()).toBeEnabled());
  });

  it('removes the empty assistant placeholder and shows an alert when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Model offline.', { status: 502 })));
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'hello');
    await user.click(sendButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Model offline.');
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.queryByText('…')).not.toBeInTheDocument();
  });

  it('keeps a partial reply when the stream fails midway', async () => {
    const encoder = new TextEncoder();
    let pulls = 0;
    // Error on a later pull: controller.error() would discard chunks still queued.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls++ === 0) controller.enqueue(encoder.encode('Partial answer'));
        else controller.error(new Error('Connection lost.'));
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'hello');
    await user.click(sendButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost.');
    expect(screen.getByText('Partial answer')).toBeInTheDocument();
  });

  it('aborts the in-flight request on unmount without showing an error', async () => {
    const { response } = pendingStreamingResponse('Working');
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);

    await user.type(input(), 'hello');
    await user.click(sendButton());
    await screen.findByText('Working');
    const signal: AbortSignal = fetchMock.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(false);

    unmount();

    expect(signal.aborted).toBe(true);
  });
});
