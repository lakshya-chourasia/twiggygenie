import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api';
import type { CartView, ChatMessage, Order, ToolCallTrace, UserProfile } from '../types';

interface GenieChatPanelProps {
  token: string;
  user: UserProfile;
  messages: ChatMessage[];
  favoriteRestaurant: string | null;
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onCartUpdated: (cart: CartView) => void;
  onOrderCreated: (order: Order) => void;
  onResetChat: () => void;
}

function getMealtimeSuggestion(): { heading: string; prompt: string } {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 11) {
    return {
      heading: 'Breakfast hours',
      prompt: 'Order a crisp South Indian breakfast under ₹300 within 30 minutes',
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      heading: 'Lunch hours',
      prompt: 'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts',
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      heading: 'Evening chaat & snacks',
      prompt: 'Find top-rated street food or chaat under ₹250 near me',
    };
  }
  return {
    heading: 'Dinner hours',
    prompt: 'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts',
  };
}

function ToolTraceRow({ trace }: { trace: ToolCallTrace }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#F3F1EC] transition-colors rounded-lg"
      >
        <div className="flex items-center gap-2 min-w-0">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6B655D]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6B655D]" />
          )}
          <span className="font-mono font-medium text-[#1A1816] truncate">{trace.name}</span>
          <span className="text-[#6B655D]">·</span>
          <span className={trace.ok ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
            {trace.ok ? 'OK' : 'Blocked'}
          </span>
        </div>
        <span className="font-mono tabular-nums text-[#6B655D] shrink-0">{trace.durationMs}ms</span>
      </button>

      {open && (
        <div className="border-t border-[#E5E1D8] px-3 py-2 space-y-2 font-mono text-[11px] text-[#4A453F]">
          <div>
            <div className="font-semibold text-[#1A1816]">Arguments</div>
            <pre className="mt-0.5 overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          <div>
            <div className="font-semibold text-[#1A1816]">Response</div>
            <pre className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-all">
              {JSON.stringify(trace.result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#1A1816]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#E85D04]" />
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

export function GenieChatPanel({
  token,
  user,
  messages,
  favoriteRestaurant,
  onMessagesChange,
  onCartUpdated,
  onOrderCreated,
  onResetChat,
}: GenieChatPanelProps) {
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [liveTraces, setLiveTraces] = useState<ToolCallTrace[]>([]);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceName, setVoiceName] = useState<'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir'>('Kore');
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [loadingAudioMsgId, setLoadingAudioMsgId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const stopAudioPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingMsgId(null);
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, liveTraces]);

  const speakMessage = async (msgId: string, text: string) => {
    if (playingMsgId === msgId) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();
    setLoadingAudioMsgId(msgId);
    setErrorMsg('');

    try {
      const res = await api.speakText(token, { text, voice: voiceName });
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audioRef.current = audio;
      setPlayingMsgId(msgId);
      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
        }
        setPlayingMsgId((cur) => (cur === msgId ? null : cur));
      };
      audio.onerror = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
        }
        setPlayingMsgId((cur) => (cur === msgId ? null : cur));
      };
      await audio.play();
    } catch (err) {
      setPlayingMsgId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate realistic voice.');
    } finally {
      setLoadingAudioMsgId((cur) => (cur === msgId ? null : cur));
    }
  };

  const mealtime = getMealtimeSuggestion();

  const starterPrompts = [
    mealtime.prompt,
    ...(favoriteRestaurant
      ? [`Order my usual from ${favoriteRestaurant}`]
      : []),
    'Bhai, ₹300 ke andar spicy dinner bhejo, bina peanut',
    'Order from Dosa Junction 7, whatever they recommend',
  ];

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isStreaming) return;

    setErrorMsg('');
    setInput('');
    setIsStreaming(true);
    setStreamingText('');
    setLiveTraces([]);
    setActiveToolName(null);

    const userMsg: ChatMessage = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      created_at: Date.now(),
    };
    onMessagesChange((prev) => [...prev, userMsg]);

    let collectedText = '';
    const collectedTraces: ToolCallTrace[] = [];

    try {
      await api.streamChat(token, trimmed, {
        onToolStart: (tool) => {
          setActiveToolName(tool.name);
        },
        onToolResult: (trace) => {
          setActiveToolName(null);
          collectedTraces.push(trace);
          setLiveTraces([...collectedTraces]);
        },
        onTextDelta: (delta) => {
          collectedText += delta;
          setStreamingText(collectedText);
        },
        onCartUpdated: (cart) => {
          onCartUpdated(cart);
        },
        onOrderCreated: (order) => {
          onOrderCreated(order);
        },
        onDone: (payload) => {
          const finalReply = payload.reply || collectedText;
          const finalTraces = payload.toolCalls?.length ? payload.toolCalls : collectedTraces;
          const msgId = `local-a-${Date.now()}`;
          onMessagesChange((prev) => [
            ...prev,
            {
              id: msgId,
              role: 'assistant',
              content: finalReply,
              tool_calls: finalTraces,
              created_at: Date.now(),
            },
          ]);
          setStreamingText('');
          setLiveTraces([]);
          setActiveToolName(null);

          if (speakReplies && finalReply.trim()) {
            void speakMessage(msgId, finalReply);
          }
        },
        onError: (msg) => {
          setErrorMsg(msg);
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Genie right now.');
    } finally {
      setIsStreaming(false);
      setActiveToolName(null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const toggleVoiceInput = async () => {
    if (isListening) {
      mediaRecorderRef.current?.stop();
      setIsListening(false);
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('Microphone recording is not supported in this browser. Type your order below.');
      return;
    }

    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsListening(false);

        const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (audioBlob.size < 200) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const resStr = typeof reader.result === 'string' ? reader.result : '';
              resolve(resStr.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed to read audio recording.'));
            reader.readAsDataURL(audioBlob);
          });

          const { transcript } = await api.transcribeAudio(token, {
            audioBase64: base64,
            mimeType: audioBlob.type || 'audio/webm',
          });
          if (transcript.trim()) {
            void sendMessage(transcript.trim());
          }
        } catch (err) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to transcribe voice recording.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      setErrorMsg('Microphone access was denied or unavailable. Check browser permissions or type below.');
    }
  };

  return (
    <section
      aria-label="Genie ordering assistant"
      className="flex flex-col rounded-xl border border-[#E5E1D8] bg-white h-[calc(100dvh-160px)] min-h-[460px] lg:h-[calc(100vh-120px)]"
    >
      {/* Top context bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E1D8] px-5 py-3.5">
        <div>
          <h1 className="font-display text-lg font-bold text-[#1A1816]">Genie Ordering Desk</h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#6B655D]">
            <span>{user.city}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{user.diet}</span>
            <span aria-hidden="true">·</span>
            <span>
              {user.allergens.length > 0
                ? `Blocks ${user.allergens.join(', ')}`
                : 'No allergen blocks'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Budget ₹{user.budget}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Genie voice persona"
            value={voiceName}
            onChange={(e) => setVoiceName(e.target.value as typeof voiceName)}
            className="rounded-lg border border-[#E5E1D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4A453F] focus:border-[#E85D04] focus:outline-none"
          >
            <option value="Kore">Kore · Warm</option>
            <option value="Zephyr">Zephyr · Bright</option>
            <option value="Puck">Puck · Upbeat</option>
            <option value="Charon">Charon · Deep</option>
            <option value="Fenrir">Fenrir · Crisp</option>
          </select>

          <button
            type="button"
            onClick={() => {
              if (speakReplies) stopAudioPlayback();
              setSpeakReplies((s) => !s);
            }}
            aria-label={speakReplies ? 'Mute spoken replies' : 'Auto-speak Genie replies'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              speakReplies
                ? 'border-[#1A1816] bg-[#1A1816] text-white'
                : 'border-[#E5E1D8] bg-white text-[#4A453F] hover:bg-[#FAF9F6]'
            }`}
          >
            {speakReplies ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span>{speakReplies ? 'Auto Voice On' : 'Auto Voice Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopAudioPlayback();
              onResetChat();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E1D8] bg-white px-3 py-1.5 text-xs font-medium text-[#4A453F] transition-colors hover:bg-[#FAF9F6] whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Chat message feed */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5" data-testid="chat-feed">
        {messages.length === 0 && !isStreaming && (
          <div className="mx-auto max-w-xl py-8">
            <p className="text-xs font-medium text-[#E85D04]">{mealtime.heading}</p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#1A1816] text-balance">
              What are you craving in {user.city}, {user.name.split(' ')[0]}?
            </h2>
            <p className="mt-2 text-sm text-[#6B655D] leading-relaxed">
              Ask in English or Hinglish. Genie checks menus, calculates live delivery ETAs,
              blocks unsafe allergens or non-matching diets in code, and previews your cart before
              placing any order.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] p-3.5 text-left text-xs font-medium text-[#1A1816] transition-colors hover:border-[#E85D04] hover:bg-white leading-relaxed"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          if (msg.role === 'system_event') {
            return (
              <div
                key={msg.id}
                className="mx-auto max-w-lg rounded-lg border border-[#E5E1D8] bg-[#F3F1EC] px-4 py-2.5 text-center text-xs font-medium text-[#1A1816]"
              >
                {msg.content}
              </div>
            );
          }

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[82%] rounded-xl bg-[#1A1816] px-4 py-3 text-sm text-white leading-relaxed">
                  {msg.content}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="space-y-2.5 max-w-[90%]">
              {msg.tool_calls && msg.tool_calls.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#6B655D]">
                    MCP tool trace ({msg.tool_calls.length})
                  </div>
                  {msg.tool_calls.map((tc) => (
                    <ToolTraceRow key={tc.id} trace={tc} />
                  ))}
                </div>
              )}
              <div className="rounded-xl border border-[#E5E1D8] bg-[#FAF9F6] px-4 py-3 text-sm text-[#1A1816] leading-relaxed">
                <FormattedMessage content={msg.content} />
                {msg.content.trim() && (
                  <div className="mt-2.5 flex items-center justify-end border-t border-[#E5E1D8]/70 pt-2">
                    <button
                      type="button"
                      onClick={() => void speakMessage(msg.id, msg.content)}
                      disabled={loadingAudioMsgId === msg.id}
                      aria-label={playingMsgId === msg.id ? 'Stop voice playback' : 'Listen to reply'}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B655D] hover:text-[#E85D04] disabled:opacity-50"
                    >
                      {playingMsgId === msg.id ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>
                            {loadingAudioMsgId === msg.id ? 'Generating voice...' : `Listen (${voiceName})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {isStreaming && (
          <div className="space-y-2.5 max-w-[90%]">
            {liveTraces.length > 0 && (
              <div className="space-y-1.5">
                {liveTraces.map((tc) => (
                  <ToolTraceRow key={tc.id} trace={tc} />
                ))}
              </div>
            )}
            {activeToolName && (
              <div className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-2 text-xs font-mono text-[#6B655D]">
                Running {activeToolName}...
              </div>
            )}
            <div className="rounded-xl border border-[#E5E1D8] bg-[#FAF9F6] px-4 py-3 text-sm text-[#1A1816] leading-relaxed">
              {streamingText ? (
                <FormattedMessage content={streamingText} />
              ) : (
                <span>{activeToolName ? 'Checking Twiggy catalog...' : 'Thinking...'}</span>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {errorMsg}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-[#E5E1D8] bg-[#FAF9F6] p-3.5 rounded-b-xl"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleVoiceInput()}
            disabled={isStreaming || isTranscribing}
            aria-label={isListening ? 'Stop voice recording' : 'Record voice order'}
            title={isListening ? 'Click to finish & transcribe' : 'Record voice order'}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              isListening
                ? 'border-[#E85D04] bg-[#E85D04] text-white'
                : 'border-[#E5E1D8] bg-white text-[#4A453F] hover:text-[#1A1816]'
            } disabled:opacity-50`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <label htmlFor="genie-chat-input" className="sr-only">
            Message Twiggy Genie
          </label>
          <input
            id="genie-chat-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isListening
                ? 'Listening... click mic when finished speaking'
                : isTranscribing
                  ? 'Transcribing voice order...'
                  : "Ask Genie in English or Hinglish, or reply 'yes' to confirm..."
            }
            disabled={isStreaming || isTranscribing}
            className="h-10 min-w-0 flex-1 rounded-lg border border-[#E5E1D8] bg-white px-3.5 text-sm text-[#1A1816] placeholder:text-[#8E887E] focus:border-[#E85D04] focus:outline-none disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={isStreaming || isTranscribing || !input.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#E85D04] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </section>
  );
}
