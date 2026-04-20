import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { DeepgramClient } from '@deepgram/sdk';
import dotenv from 'dotenv';

dotenv.config();

const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
if (!DEEPGRAM_API_KEY) throw new Error('Missing DEEPGRAM_API_KEY in .env');

const PORT = Number(process.env.PORT) || 3001;
const DG_ENDPOINTING = Number(process.env.DG_ENDPOINTING) || 300;
const DG_UTTERANCE_END_MS = Number(process.env.DG_UTTERANCE_END_MS) || 1000;

interface Segment {
  speaker: number;
  text: string;
}

interface Word {
  word: string;
  punctuated_word?: string;
  speaker?: number;
}

function groupWordsBySpeaker(words: Word[]): Segment[] {
  const segments: Segment[] = [];
  for (const word of words) {
    const speaker = word.speaker ?? 0;
    const text = word.punctuated_word ?? word.word;
    const last = segments[segments.length - 1];
    if (last && last.speaker === speaker) {
      last.text += ' ' + text;
    } else {
      segments.push({ speaker, text });
    }
  }
  return segments;
}

const server = http.createServer();
const wss = new WebSocketServer({ server });

console.log(`[server] starting on port ${PORT}`);

wss.on('connection', (clientWs: WebSocket) => {
  console.log('[ws] client connected');

  const dgClient = new DeepgramClient({ apiKey: DEEPGRAM_API_KEY });

  const dgSocket = dgClient.listen.v1
    .connect({
      model: 'nova-2',
      language: 'multi',
      smart_format: 'true',
      interim_results: 'true',
      diarize: 'true',
      endpointing: DG_ENDPOINTING,
      utterance_end_ms: DG_UTTERANCE_END_MS,
      vad_events: 'true',
      Authorization: `Token ${DEEPGRAM_API_KEY}`,
    })
    .then((socket) => {
      socket.on('open', () => {
        console.log('[deepgram] connection open');
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'ready' }));
        }
      });

      socket.on('message', (data) => {
        if (data.type === 'UtteranceEnd') {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'utterance_end' }));
          }
          return;
        }
        if (data.type !== 'Results') return;
        const alt = data.channel.alternatives[0];
        if (!alt) return;

        const words = alt.words as Word[];
        if (!words || words.length === 0) return;

        // RAW LOG: ver qué speakers manda Deepgram realmente
        console.log(
          `[deepgram] words (final=${data.is_final} speech_final=${data.speech_final}):`,
          words.map((w) => `${w.punctuated_word ?? w.word}[spk=${w.speaker}]`).join(' '),
        );

        const segments = groupWordsBySpeaker(words);
        console.log(`[deepgram] segments:`, segments);

        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: 'segments',
              segments,
              is_final: data.is_final ?? false,
            }),
          );
        }
      });

      socket.on('error', (err) => {
        console.error('[deepgram] error:', err);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: String(err) }));
        }
      });

      socket.on('close', () => {
        console.log('[deepgram] connection closed');
      });

      socket.connect();
      return socket;
    })
    .catch((err: unknown) => {
      console.error('[deepgram] connect failed:', err);
      clientWs.close();
      return null;
    });

  clientWs.on('message', async (data: Buffer) => {
    const socket = await dgSocket;
    if (socket && socket.readyState === 1) {
      socket.sendMedia(data);
    }
  });

  clientWs.on('close', async () => {
    console.log('[ws] client disconnected');
    const socket = await dgSocket;
    socket?.close();
  });
});

server.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
});
