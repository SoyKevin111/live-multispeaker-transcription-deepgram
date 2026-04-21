import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { DeepgramClient } from '@deepgram/sdk';
import dotenv from 'dotenv';

dotenv.config();

const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
if (!DEEPGRAM_API_KEY) throw new Error('Missing DEEPGRAM_API_KEY in .env');

const PORT = Number(process.env.PORT) || 3001;
const CHUNK_INTERVAL = Number(process.env.CHUNK_INTERVAL) || 3000;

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

const dgClient = new DeepgramClient({ apiKey: DEEPGRAM_API_KEY });
const server = http.createServer();
const wss = new WebSocketServer({ server });

console.log(`[server] starting on port ${PORT} — chunk interval: ${CHUNK_INTERVAL}ms`);

wss.on('connection', (clientWs: WebSocket) => {
  console.log('[ws] client connected');

  clientWs.send(JSON.stringify({ type: 'ready', chunkInterval: CHUNK_INTERVAL }));

  clientWs.on('message', async (data: Buffer) => {
    try {
      const response = await dgClient.listen.v1.media.transcribeFile(data, {
        model: 'nova-2',
        language: 'multi',
        smart_format: true,
        diarize: true,
      });

      if (!('results' in response)) return;

      const alt = response.results?.channels?.[0]?.alternatives?.[0];
      if (!alt?.words?.length) return;

      const words = alt.words as Word[];

      console.log(
        '[deepgram] words:',
        words.map((w) => `${w.punctuated_word ?? w.word}[spk=${w.speaker}]`).join(' '),
      );

      const segments = groupWordsBySpeaker(words);
      console.log('[deepgram] segments:', segments);

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'segments', segments }));
      }
    } catch (err) {
      console.error('[deepgram] transcribe failed:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', message: String(err) }));
      }
    }
  });

  clientWs.on('close', () => {
    console.log('[ws] client disconnected');
  });
});

server.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
});
