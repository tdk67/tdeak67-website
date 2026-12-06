import React, { useState, useRef, useEffect, useCallback } from 'react';
import appConfig from '../config.json';
import { sendMessageToGemini, rememberMessage } from '../services/geminiService';
import {
  ByokConfig,
  ByokProvider,
  ModelOption,
  PROVIDER_PRESETS,
  clearByokConfig,
  loadByokConfig,
  resetByokEngine,
  saveByokConfig,
  streamMessageWithByok,
  validateAndFetchTopModels,
} from '../services/byokService';
import { ChatMessage } from '../types';
import { useChatRateLimit } from '../hooks/useChatRateLimit';
import ChatWindow from './ChatWindow';

const ChatWidget: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [toolStatus, setToolStatus] = useState('');

  const [byokConfig, setByokConfig] = useState<ByokConfig>(() => loadByokConfig());
  const [draftConfig, setDraftConfig] = useState<ByokConfig>(() => loadByokConfig());
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const [validating, setValidating] = useState(false);
  const [validationStatus, setValidationStatus] = useState<{ valid: boolean; message: string } | null>(null);
  const [customModelMode, setCustomModelMode] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      text: "Hello! I'm Tamas's AI assistant. Ask me about his experience with Agentic AI, his work at LHS/Ericsson, or his technical skills.\n\n*Tip: You can also bring your own API key (BYOK) via the **⚙ Settings** button above to run the two-agent Open Agentic Web network directly in your browser.*",
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const settingsCheckboxRef = useRef<HTMLInputElement>(null);
  const launcherBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const { secondsLeft, tryConsume } = useChatRateLimit();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  // Focus management: focus input (or settings checkbox) on open; restore launcher focus on close
  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const t = setTimeout(() => {
        if (showSettings) {
          settingsCheckboxRef.current?.focus();
        } else {
          chatInputRef.current?.focus();
        }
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
  }, [isOpen, showSettings]);

  // Close chat on Escape only when no modal <dialog open> is active
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape' && isOpen) {
        setShowSettings(false);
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

  const handleValidateKey = useCallback(async (configToTest: ByokConfig = draftConfig) => {
    setValidating(true);
    setValidationStatus(null);
    const result = await validateAndFetchTopModels(configToTest);
    setValidating(false);
    setValidationStatus({ valid: result.valid, message: result.message });
    if (result.valid && result.models.length > 0) {
      const current = configToTest.model.trim();
      const hasCurrent = current && result.models.some((m) => m.id === current);
      const merged = hasCurrent
        ? result.models
        : current
          ? [{ id: current, label: `${current} (current)` }, ...result.models]
          : result.models;
      setAvailableModels(merged);
      setCustomModelMode(false);
    }
    return result.valid;
  }, [draftConfig]);

  const handleToggleSettings = useCallback(() => {
    const nextOpen = !showSettings;
    setDraftConfig(byokConfig);
    setValidationStatus(null);
    setShowSettings(nextOpen);
    if (nextOpen && byokConfig.apiKey.trim()) {
      void handleValidateKey(byokConfig);
    }
  }, [byokConfig, handleValidateKey, showSettings]);

  const handleProviderChange = useCallback((provider: ByokProvider) => {
    const preset = PROVIDER_PRESETS[provider];
    setAvailableModels([]);
    setValidationStatus(null);
    setDraftConfig((prev) => ({
      ...prev,
      provider,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
    }));
  }, []);

  const handleSaveSettings = useCallback(async () => {
    if (draftConfig.enabled) {
      const ok = await handleValidateKey(draftConfig);
      if (!ok) return;
    }
    resetByokEngine();
    saveByokConfig(draftConfig);
    setByokConfig(draftConfig);
    setShowSettings(false);
    setAnnouncement(
      draftConfig.enabled
        ? `BYOK settings saved. Using ${draftConfig.model}.`
        : 'BYOK disabled. Using site default proxy.'
    );
  }, [draftConfig, handleValidateKey]);

  const handleUseSiteDefault = useCallback(() => {
    const reset = clearByokConfig();
    setByokConfig(reset);
    setDraftConfig(reset);
    setAvailableModels([]);
    setValidationStatus(null);
    setShowSettings(false);
    setAnnouncement('Switched back to site default proxy.');
  }, []);

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputValue.trim() || isLoading || secondsLeft > 0) return;

    const isByokActive = byokConfig.enabled && Boolean(byokConfig.apiKey.trim());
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
    setToolStatus('');
    setAnnouncement('Sending message to AI assistant...');

    setMessages((prev) => [
      ...prev,
      { role: 'user', text: userText },
      { role: 'model', text: '', isStreaming: true },
    ]);

    try {
      const stream = isByokActive
        ? streamMessageWithByok(userText, byokConfig, setToolStatus)
        : sendMessageToGemini(userText);

      if (!isByokActive) {
        rememberMessage('user', userText);
      }

      let fullResponse = '';
      let hasResponse = false;

      for await (const chunk of stream) {
        hasResponse = true;
        fullResponse += chunk;
        updateLastMessage({ text: fullResponse, isStreaming: true });
      }

      if (!isByokActive && fullResponse.trim()) {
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
      const errText =
        isByokActive && error instanceof Error
          ? `⚠️ BYOK error: ${error.message}`
          : 'Sorry, something went wrong. Please try again.';
      updateLastMessage({ text: errText, isStreaming: false });
      setAnnouncement(errText);
    } finally {
      setToolStatus('');
      setIsLoading(false);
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
          toolStatus={toolStatus}
          showSettings={showSettings}
          byokConfig={byokConfig}
          draftConfig={draftConfig}
          availableModels={availableModels}
          validating={validating}
          validationStatus={validationStatus}
          customModelMode={customModelMode}
          messagesEndRef={messagesEndRef}
          chatInputRef={chatInputRef}
          settingsCheckboxRef={settingsCheckboxRef}
          onInputChange={setInputValue}
          onSubmit={handleSendMessage}
          onClose={() => {
            setShowSettings(false);
            setAnnouncement('');
            setIsOpen(false);
          }}
          onToggleSettings={handleToggleSettings}
          onChangeDraft={(next) => {
            setValidationStatus(null);
            setDraftConfig(next);
          }}
          onProviderChange={handleProviderChange}
          onValidate={() => void handleValidateKey(draftConfig)}
          onToggleCustomModel={() => setCustomModelMode((prev) => !prev)}
          onUseSiteDefault={handleUseSiteDefault}
          onCancelSettings={() => setShowSettings(false)}
          onSaveSettings={() => void handleSaveSettings()}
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
            if (!next) setShowSettings(false);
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
