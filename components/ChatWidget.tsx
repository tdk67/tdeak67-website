import React, { useState, useRef, useEffect, useCallback } from 'react';
import appConfig from '../config.json';
import { sendMessageToGemini, rememberMessage } from '../services/geminiService';
import { ChatMessage } from '../types';
import { useChatRateLimit } from '../hooks/useChatRateLimit';
import ChatWindow from './ChatWindow';

const ChatWidget: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      text: "Hello! I'm Tamas's AI assistant. Ask me about his experience with Agentic AI, his work at LHS/Ericsson, or his technical skills.\n\n*Want to use your own API key? Scroll to **Bring Your Own AI Key** below.*",
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const launcherBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const { secondsLeft, tryConsume } = useChatRateLimit();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  // Focus management: focus input on open; restore launcher focus on close only if focus was inside chat
  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const t = setTimeout(() => {
        chatInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(t);
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const active = document.activeElement;
      const chatEl = document.getElementById('chat-window');
      if (!active || active === document.body || chatEl?.contains(active)) {
        launcherBtnRef.current?.focus();
      }
    }
  }, [isOpen]);

  // Close chat on Escape only when no modal <dialog open> is active
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const updateLastMessage = useCallback((patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((msg, idx) => (idx === prev.length - 1 ? { ...msg, ...patch } : msg))
    );
  }, []);

  const handleOpenByokSection = useCallback(() => {
    setIsOpen(false);
    window.dispatchEvent(new CustomEvent('tdeak:open-assistant'));
    const el = document.getElementById('assistant');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputValue.trim() || isLoading || secondsLeft > 0) return;

    const userText = inputValue.trim().slice(0, appConfig.chatClient.maxPromptChars);
    const rateCheck = tryConsume();
    if (!rateCheck.allowed) {
      const label = rateCheck.reason === 'burst' ? 'Spam Protection' : 'Rate Limit Exceeded';
      const notice = `${label}: Please wait ${rateCheck.waitSeconds} seconds before sending another message.`;
      setMessages((prev) => [
        ...prev,
        { role: 'user', text: userText },
        { role: 'model', text: `⚠️ **${label}**: Please wait **${rateCheck.waitSeconds}** seconds before sending another message.` },
      ]);
      setAnnouncement(notice);
      return;
    }

    setInputValue('');
    setIsLoading(true);
    setAnnouncement('Sending message to AI assistant...');

    setMessages((prev) => [
      ...prev,
      { role: 'user', text: userText },
      { role: 'model', text: '', isStreaming: true },
    ]);

    try {
      const stream = sendMessageToGemini(userText);
      rememberMessage('user', userText);
      let fullResponse = '';
      let hasResponse = false;

      for await (const chunk of stream) {
        hasResponse = true;
        fullResponse += chunk;
        updateLastMessage({ text: fullResponse, isStreaming: true });
      }

      if (fullResponse.trim()) {
        rememberMessage('model', fullResponse.trim());
      }

      if (!hasResponse) {
        const fallback = 'The chat assistant is temporarily unavailable. Please try again later.';
        updateLastMessage({ text: fallback, isStreaming: false });
        setAnnouncement(fallback);
      } else {
        updateLastMessage({ isStreaming: false });
        setAnnouncement(`Assistant replied: ${fullResponse.trim().slice(0, 180)}`);
      }
    } catch (error) {
      console.error(error);
      const errText = 'Sorry, something went wrong. Please try again.';
      updateLastMessage({ text: errText, isStreaming: false });
      setAnnouncement(errText);
    } finally {
      setIsLoading(false);
      // Keep keyboard focus on the chat input if chat remains open
      requestAnimationFrame(() => {
        const chatEl = document.getElementById('chat-window');
        const active = document.activeElement;
        if (chatEl && (!active || active === document.body || chatEl.contains(active))) {
          chatInputRef.current?.focus();
        }
      });
    }
  };

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end font-sans">
      {isOpen && (
        <ChatWindow
          messages={messages}
          inputValue={inputValue}
          isLoading={isLoading}
          secondsLeft={secondsLeft}
          announcement={announcement}
          messagesEndRef={messagesEndRef}
          chatInputRef={chatInputRef}
          onInputChange={setInputValue}
          onSubmit={handleSendMessage}
          onClose={() => {
            setAnnouncement('');
            setIsOpen(false);
          }}
          onOpenByokSection={handleOpenByokSection}
        />
      )}

      {!isOpen && (
        <div className="font-hand text-xl text-ink font-bold bg-paper-hi border border-rule px-3.5 py-1 rounded-2xl shadow-sm mb-2 transform -rotate-3 select-none hidden sm:block">
          Ask my AI assistant!
        </div>
      )}

      <button
        ref={launcherBtnRef}
        type="button"
        onClick={() =>
          setIsOpen((prev) => {
            const next = !prev;
            setAnnouncement(next ? 'AI Assistant chat opened.' : '');
            return next;
          })
        }
        aria-expanded={isOpen}
        aria-controls="chat-window"
        className={`${isOpen ? 'bg-chrome text-chrome-fg' : 'bg-accent text-accent-ink'} hover:opacity-95 p-4 rounded-full shadow-lg transition-transform transition-colors duration-200 motion-safe:hover:scale-105 flex items-center justify-center focus:outline-none focus:ring-4 focus:ring-accent/40 focus:ring-offset-2`}
        aria-label={isOpen ? 'Close Chat' : 'Open AI Assistant Chat'}
      >
        {isOpen ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
            />
          </svg>
        )}
      </button>
    </div>
  );
};

export default ChatWidget;
