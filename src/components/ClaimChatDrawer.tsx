/**
 * Multi-Turn Streaming Gemini Claim Assistant Drawer (`gemini-4-hydrogen` / `gemini-4-neon`).
 *
 * Slide-over conversational assistant grounded in published IRDAI circulars and
 * the user's live deterministic claim audit context. Maintains full multi-turn
 * conversation history in a scrollable thread, streams tokens via SSE for fast
 * first-token feedback, and safely renders structured text without raw HTML injection.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { formatInr } from '../engine/irdaiAuditEngine';
import { streamClaimChat } from '../services/apiClient';
import type { ChatClaimContext, ChatMessage, ChatMode } from '../types/claim';

interface ClaimChatDrawerProps {
  isOpen: boolean;
  claimContext: ChatClaimContext | null;
  pendingPrompt: string | null;
  onConsumePendingPrompt: () => void;
  onClose: () => void;
}

/**
 * Safely renders bold (`**text**`) inline segments as React elements (zero raw HTML).
 */
function renderInlineSafeText(text: string): React.ReactNode[] {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{seg}</React.Fragment>;
  });
}

/**
 * Safely formats assistant markdown-like text into clean paragraphs and bullet lists.
 */
function SafeMessageContent({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`${keyPrefix}-ul`} className="my-1.5 space-y-1 pl-4 list-disc text-slate-700">
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineSafeText(item)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(`empty-${idx}`);
      return;
    }
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }
    flushList(`para-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="my-1 leading-relaxed">
        {renderInlineSafeText(trimmed)}
      </p>
    );
  });
  flushList('end');

  return <div className="text-xs sm:text-[13px]">{blocks}</div>;
}

export const ClaimChatDrawer: React.FC<ClaimChatDrawerProps> = ({
  isOpen,
  claimContext,
  pendingPrompt,
  onConsumePendingPrompt,
  onClose,
}) => {
  const [mode, setMode] = useState<ChatMode>('fast');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const starterPrompts = useMemo(() => {
    if (claimContext && claimContext.findings.length > 0) {
      const topTpa = claimContext.findings.find((f) => f.target === 'tpa');
      const topHosp = claimContext.findings.find((f) => f.target === 'hospital');
      return [
        topTpa
          ? `What exact IRDAI rule challenges the ${formatInr(topTpa.recoverable_inr)} cut on ${topTpa.item_description}?`
          : `Summarize my ${formatInr(claimContext.total_recoverable_inr)} recoverable findings for the desk.`,
        topHosp
          ? `Give me polite exact wording to ask the hospital billing desk to remove ${formatInr(claimContext.hospital_challenge_inr)} in Lists II–IV charges.`
          : 'What documents should I collect before leaving the hospital billing desk?',
        'How do I escalate to the Insurance Ombudsman if the TPA rejects my reconsideration?',
      ];
    }
    return [
      'Which hospital charges are exempt from room-rent proportionate deductions under IRDAI 2020?',
      'What are IRDAI Annexure I Lists II, III, and IV subsumed items?',
      'How should a 20% senior citizen co-pay be calculated on a hospital bill?',
    ];
  }, [claimContext]);

  // Auto-scroll smoothly to newest streamed text
  useEffect(() => {
    if (!isOpen) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isOpen]);

  // Focus input when opened and allow Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    setChatError(null);
    setInputValue('');

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    const assistantMsgId = `model-${Date.now() + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: 'model',
      text: '',
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderAssistant]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await streamClaimChat({
        messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        mode,
        claimContext,
        signal: controller.signal,
        onChunk: (delta) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, text: m.text + delta } : m
            )
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? { ...m, model: result.model, latencyMs: result.latencyMs }
            : m
        )
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.text
              ? { ...m, text: 'Response stopped.' }
              : m
          )
        );
      } else {
        setChatError(
          err instanceof Error ? err.message : 'Unable to reach Claim Assistant.'
        );
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || Boolean(m.text)));
      }
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  };

  // Trigger contextual prompt passed from Screen 2 or Screen 3
  useEffect(() => {
    if (isOpen && pendingPrompt && !isStreaming) {
      const promptToSend = pendingPrompt;
      onConsumePendingPrompt();
      void sendMessage(promptToSend);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pendingPrompt]);

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleClearChat = () => {
    abortControllerRef.current?.abort();
    setMessages([]);
    setChatError(null);
    setIsStreaming(false);
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Clipboard may be restricted in headless mode
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/25"
      role="dialog"
      aria-modal="true"
      aria-label="ClaimKavach IRDAI Billing Assistant"
    >
      {/* Click outside to dismiss */}
      <button
        type="button"
        aria-label="Close assistant backdrop"
        onClick={onClose}
        className="flex-1 cursor-default"
      />

      <aside className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-950">
              ClaimKavach Assistant
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {claimContext
                ? `Audit context loaded · ${formatInr(claimContext.total_recoverable_inr)} flagged`
                : 'IRDAI rules & hospital billing desk guidance'}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                aria-label="Clear conversation"
                title="Clear conversation"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Claim Assistant"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Mode Selector (Fast Guide vs Deep Policy Check) */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500">Response Mode</span>
          <div
            role="group"
            aria-label="Assistant reasoning mode"
            className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('fast')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'fast'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Fast Guide
            </button>
            <button
              type="button"
              onClick={() => setMode('deep')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'deep'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Deep Policy Check
            </button>
          </div>
        </div>

        {/* Scrollable Conversation Thread */}
        <div
          data-testid="chat-message-thread"
          className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
        >
          {messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-900">
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Ask anything about your hospital bill or IRDAI claim rules
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {claimContext
                      ? `I have your audited ${claimContext.hospital_name} breakdown (${formatInr(
                          claimContext.total_billed_inr
                        )} billed, ${formatInr(
                          claimContext.total_recoverable_inr
                        )} flagged). Ask for desk scripts, IRDAI clause references, or escalation steps.`
                      : 'Ask about IRDAI Annexure I Lists II–IV, proportionate deduction exemptions, co-pay math, or TPA dispute steps.'}
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <p className="text-[11px] font-semibold text-slate-500">Quick Questions</p>
                {starterPrompts.map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="block w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left text-xs leading-relaxed text-slate-800 transition-colors hover:border-blue-900/40 hover:bg-slate-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-3.5 py-2.5 ${
                      isUser
                        ? 'bg-blue-900 text-white text-xs sm:text-[13px] leading-relaxed'
                        : 'border border-slate-200 bg-slate-50 text-slate-900'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    ) : msg.text ? (
                      <SafeMessageContent text={msg.text} />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-900" aria-hidden="true" />
                        Reviewing IRDAI rules...
                      </span>
                    )}
                  </div>

                  {!isUser && msg.text && (
                    <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-slate-400">
                      {msg.latencyMs ? (
                        <span className="font-mono tabular-nums">
                          {(msg.latencyMs / 1000).toFixed(1)}s
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg)}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {chatError && (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {chatError}
            </p>
          )}
          <div ref={threadEndRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(inputValue);
          }}
          className="border-t border-slate-200 bg-white px-4 py-3"
        >
          <div className="flex items-end gap-2">
            <label htmlFor="claim-chat-input" className="sr-only">
              Ask ClaimKavach Assistant
            </label>
            <textarea
              id="claim-chat-input"
              ref={inputRef}
              rows={2}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(inputValue);
                }
              }}
              placeholder="Ask about a deduction, IRDAI circular, or desk script..."
              className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                aria-label="Stop response"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputValue.trim()}
                aria-label="Send message"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-900 text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            For caregiver understanding only—confirm changes with your doctor, hospital desk, or TPA.
          </p>
        </form>
      </aside>
    </div>
  );
};
