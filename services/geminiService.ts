import appConfig from '../config.json';

const CHAT_ENDPOINT = appConfig.chatClient.endpoint;
const RECENT_KEY = 'tdeak_chat_recent_context';

export class ChatServiceError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ChatServiceError';
    this.status = status;
  }
}

function parseNdjsonFrame(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let frame: unknown;
  try {
    frame = JSON.parse(trimmed);
  } catch {
    throw new ChatServiceError('The AI stream returned a malformed response. Please try again.');
  }
  if (!frame || typeof frame !== 'object') {
    throw new ChatServiceError('The AI stream returned a malformed response. Please try again.');
  }
  const record = frame as { t?: unknown; error?: unknown };
  if (typeof record.error === 'string' && record.error.trim()) {
    throw new ChatServiceError(record.error);
  }
  if (typeof record.t === 'string' && record.t.length > 0) {
    return record.t;
  }
  return null;
}

/**
 * Stream a chat message through the server-side proxy using NDJSON framing.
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
    if (value) {
      buffer += decoder.decode(value, { stream: !done });
    } else if (done) {
      buffer += decoder.decode();
    }

    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      const text = parseNdjsonFrame(line);
      if (text !== null) {
        yield text;
      }
      newlineIdx = buffer.indexOf('\n');
    }

    if (done) {
      const text = parseNdjsonFrame(buffer);
      if (text !== null) {
        yield text;
      }
      break;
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
