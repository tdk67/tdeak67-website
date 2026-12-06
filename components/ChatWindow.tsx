import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import appConfig from '../config.json';
import { ChatMessage } from '../types';
import { ByokConfig, ByokProvider, ModelOption } from '../services/byokService';
import ByokSettingsPanel from './ByokSettingsPanel';

interface ChatWindowProps {
  messages: ChatMessage[];
  inputValue: string;
  isLoading: boolean;
  secondsLeft: number;
  announcement: string;
  toolStatus: string;
  showSettings: boolean;
  byokConfig: ByokConfig;
  draftConfig: ByokConfig;
  availableModels: ModelOption[];
  validating: boolean;
  validationStatus: { valid: boolean; message: string } | null;
  customModelMode: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  chatInputRef: React.RefObject<HTMLInputElement>;
  settingsCheckboxRef: React.RefObject<HTMLInputElement>;
  onInputChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  onToggleSettings: () => void;
  onChangeDraft: (next: ByokConfig) => void;
  onProviderChange: (provider: ByokProvider) => void;
  onValidate: () => void;
  onToggleCustomModel: () => void;
  onUseSiteDefault: () => void;
  onCancelSettings: () => void;
  onSaveSettings: () => void;
}

const ChatWindow: React.FC<ChatWindowProps> = ({
  messages,
  inputValue,
  isLoading,
  secondsLeft,
  announcement,
  toolStatus,
  showSettings,
  byokConfig,
  draftConfig,
  availableModels,
  validating,
  validationStatus,
  customModelMode,
  messagesEndRef,
  chatInputRef,
  settingsCheckboxRef,
  onInputChange,
  onSubmit,
  onClose,
  onToggleSettings,
  onChangeDraft,
  onProviderChange,
  onValidate,
  onToggleCustomModel,
  onUseSiteDefault,
  onCancelSettings,
  onSaveSettings,
}) => {
  const isByokActive = byokConfig.enabled && Boolean(byokConfig.apiKey.trim());

  return (
    <section
      id="chat-window"
      role="dialog"
      aria-modal="false"
      aria-labelledby="chat-window-title"
      className="bg-paper-hi w-[calc(100vw-32px)] sm:w-[390px] h-[70dvh] sm:h-[560px] rounded-3xl shadow-sheet flex flex-col border border-rule-2 overflow-hidden mb-4 transition-opacity duration-200 ease-in-out"
    >
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {/* Header (persistent dark chrome in light & dark modes) */}
      <div className="bg-chrome text-chrome-fg p-4 flex justify-between items-center flex-shrink-0 border-b border-rule">
        <div className="min-w-0">
          <h3 id="chat-window-title" className="font-semibold text-sm text-chrome-fg">
            Ask about Tamas
          </h3>
          <p className="text-xs text-chrome-muted truncate">
            {isByokActive
              ? `BYOK · ${byokConfig.model}`
              : appConfig.chatClient.providerLabel}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleSettings}
            aria-expanded={showSettings}
            aria-label="Open BYOK Settings"
            title="BYOK / Open Agentic Web Settings"
            className={`p-1.5 rounded-md focus:outline-none focus:ring-2 focus:ring-accent-2 transition-colors ${
              showSettings
                ? 'bg-accent text-accent-ink'
                : 'text-chrome-muted hover:text-chrome-fg'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chat Window (or press Escape)"
            className="text-chrome-muted hover:text-chrome-fg focus:outline-none focus:ring-2 focus:ring-accent-2 rounded-md p-1"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </div>

      {showSettings ? (
        <ByokSettingsPanel
          draftConfig={draftConfig}
          availableModels={availableModels}
          validating={validating}
          validationStatus={validationStatus}
          customModelMode={customModelMode}
          enabledCheckboxRef={settingsCheckboxRef}
          onChangeDraft={onChangeDraft}
          onProviderChange={onProviderChange}
          onValidate={onValidate}
          onToggleCustomModel={onToggleCustomModel}
          onUseSiteDefault={onUseSiteDefault}
          onCancel={onCancelSettings}
          onSave={onSaveSettings}
        />
      ) : (
        <>
          {/* Messages Area */}
          <div
            className="flex-1 overflow-y-auto p-4 bg-paper space-y-4 scrollbar-hide"
            role="log"
            aria-busy={isLoading}
            aria-label="Chat message history"
          >
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] p-3 rounded-lg text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-accent text-accent-ink rounded-br-none shadow-sm'
                      : 'bg-paper-hi border border-rule text-ink rounded-bl-none shadow-sm'
                  }`}
                >
                  {msg.role === 'model' ? (
                    <div className="markdown-body">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          ul: ({ ...props }) => <ul className="list-disc pl-5 mb-2 space-y-1" {...props} />,
                          ol: ({ ...props }) => <ol className="list-decimal pl-5 mb-2 space-y-1" {...props} />,
                          li: ({ ...props }) => <li className="pl-1" {...props} />,
                          p: ({ ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                          h1: ({ children, ...props }) => <h1 className="font-bold text-lg mb-2" {...props}>{children}</h1>,
                          h2: ({ children, ...props }) => <h2 className="font-bold text-md mb-2" {...props}>{children}</h2>,
                          strong: ({ ...props }) => <strong className="font-bold text-ink" {...props} />,
                          a: ({ href, ...props }) => {
                            const isSafe = href && !href.toLowerCase().startsWith('javascript:');
                            return (
                              // eslint-disable-next-line jsx-a11y/anchor-has-content
                              <a
                                href={isSafe ? href : '#'}
                                className="text-accent underline hover:opacity-85"
                                target="_blank"
                                rel="noopener noreferrer"
                                {...props}
                              />
                            );
                          },
                          code: ({ ...props }) => (
                            <code className="bg-paper-2 px-1 py-0.5 rounded text-ink font-mono text-xs border border-rule" {...props} />
                          ),
                        }}
                      >
                        {msg.text}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    msg.text
                  )}
                  {msg.isStreaming && (
                    <span className="inline-block w-1 h-4 ml-1 bg-muted animate-pulse" aria-hidden="true">
                      |
                    </span>
                  )}
                </div>
              </div>
            ))}
            {toolStatus && (
              <p className="text-xs text-muted italic px-1" aria-hidden="true">
                {toolStatus}
              </p>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area: readOnly while streaming preserves keyboard focus */}
          <form onSubmit={onSubmit} className="p-3 bg-paper-hi border-t border-rule flex-shrink-0">
            <div className="relative">
              <input
                ref={chatInputRef}
                type="text"
                maxLength={appConfig.chatClient.maxPromptChars}
                aria-label="Message input for AI Assistant"
                aria-busy={isLoading}
                className="w-full pl-4 pr-10 py-2.5 bg-paper-2 rounded-full text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent transition-colors placeholder-muted disabled:opacity-60 read-only:opacity-75 border border-rule"
                placeholder={
                  secondsLeft > 0
                    ? `Rate limit: wait ${secondsLeft}s...`
                    : isLoading
                      ? 'Waiting for reply...'
                      : 'Ask me about Tamas...'
                }
                value={inputValue}
                onChange={(e) => onInputChange(e.target.value)}
                readOnly={isLoading}
                disabled={secondsLeft > 0}
              />
              <button
                type="submit"
                aria-label="Send message"
                disabled={isLoading || secondsLeft > 0 || !inputValue.trim()}
                className={`absolute right-2 top-1/2 transform -translate-y-1/2 p-1 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-accent ${
                  inputValue.trim() && secondsLeft === 0 && !isLoading
                    ? 'text-accent hover:bg-accent-wash'
                    : 'text-muted'
                }`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                </svg>
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
};

export default ChatWindow;
