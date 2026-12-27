import { GoogleGenAI } from '@google/genai';

// Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    timeout: 25000,
  },
});

export type GenieVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
const VALID_VOICES: ReadonlySet<GenieVoiceName> = new Set([
  'Kore',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
]);

export function formatTextForSpeech(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/^[•\-*]\s+/gm, '')
    .replace(/₹\s*([\d,]+)/g, '$1 rupees')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 650);
}

export async function synthesizeGenieSpeech(params: {
  text: string;
  voice?: string;
}): Promise<{ audioBase64: string; mimeType: string; voice: GenieVoiceName }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const spokenText = formatTextForSpeech(params.text);
  if (!spokenText) {
    throw new Error('No speakable text provided.');
  }

  const voice: GenieVoiceName = VALID_VOICES.has(params.voice as GenieVoiceName)
    ? (params.voice as GenieVoiceName)
    : 'Kore';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: spokenText,
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Warm, natural, friendly food concierge voice, clear pronunciation and natural pacing',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Gemini TTS did not return audio data.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    voice,
  };
}

export async function transcribeGenieAudio(params: {
  audioBase64: string;
  mimeType?: string;
}): Promise<{ transcript: string }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  if (!params.audioBase64) {
    throw new Error('Audio payload is required.');
  }

  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: params.audioBase64,
        mime_type: cleanMime,
      },
      {
        type: 'text',
        text: 'Transcribe this food ordering voice message accurately in English or Hinglish. Return only the spoken text without extra commentary.',
      },
    ],
    store: false,
  });

  const transcript = interaction.output_text?.trim() ?? '';
  if (!transcript) {
    throw new Error('Could not recognize speech from the recording.');
  }

  return { transcript };
}
