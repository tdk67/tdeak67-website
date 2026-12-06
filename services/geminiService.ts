import appConfig from '../config.json';

const CHAT_ENDPOINT = appConfig.chatClient.endpoint;
const RECENT_KEY = 'tdeak_chat_recent_context';
const STREAM_ERROR_SENTINEL = '__CHAT_PROXY_ERROR__';

export class ChatServiceError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ChatServiceError';
    this.status = status;
  }
}

/**
 * Stream a chat message through the server-side proxy.
 * Throws ChatServiceError on transport, HTTP non-2xx, or mid-stream failures
 * so callers never mistake an error message for a valid assistant turn.
 */
export const sendMessageToGemini = async function* (message: string) {
  const conversation = getRecentMessages();

  let res: Response;
  try {
    res = await fetch(CHAT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, conversation }),
    });
  } catch (err) {
    console.error('chat proxy unreachable', err);
    throw new ChatServiceError('I cannot reach the chat service right now. Please try again later.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error('chat proxy error', res.status, errText.slice(0, 300));
    if (res.status === 429) {
      throw new ChatServiceError('You are sending messages too fast. Please wait a moment and try again.', 429);
    }
    if (res.status === 503) {
      throw new ChatServiceError('The chat service is temporarily busy or unavailable. Please try again later.', 503);
    }
    throw new ChatServiceError('The AI service returned an error. Please try again later.', res.status);
  }

  if (!res.body) {
    throw new ChatServiceError('Chat service returned an empty stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    if (buffer.includes(STREAM_ERROR_SENTINEL)) {
      throw new ChatServiceError('The AI stream was interrupted. Please try again.');
    }
    if (buffer.length > 0) {
      yield buffer;
      buffer = '';
    }
  }
};

function getRecentMessages(): { role: 'user' | 'model'; text: string }[] {
  const limit = appConfig.chatLimits.maxContextMessages;
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
      .slice(-limit);
  } catch {
    return [];
  }
}

export function rememberMessage(role: 'user' | 'model', text: string) {
  const { maxPromptChars, maxStoredContextMessages } = appConfig.chatLimits;
  try {
    const history = getRecentMessages();
    history.push({ role, text: text.slice(0, maxPromptChars) });
    localStorage.setItem(RECENT_KEY, JSON.stringify(history.slice(-maxStoredContextMessages)));
  } catch {
    /* non-fatal */
  }
}
