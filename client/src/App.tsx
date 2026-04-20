import { useState, useRef, useCallback } from 'react';

const WS_URL = 'ws://localhost:3001';
const CHUNK_INTERVAL_MS = Number(import.meta.env.VITE_CHUNK_INTERVAL_MS) || 3000;

type Status = 'idle' | 'connecting' | 'recording' | 'error';

interface Segment {
  speaker: number;
  text: string;
}

type ServerMessage =
  | { type: 'ready' }
  | { type: 'segments'; segments: Segment[]; is_final: boolean }
  | { type: 'utterance_end' }
  | { type: 'error'; message: string };

const SPEAKER_COLORS: { bg: string; badge: string; text: string }[] = [
  { bg: 'bg-blue-500',    badge: 'bg-blue-500/20 text-blue-300 ring-blue-500/40',    text: 'text-blue-100'    },
  { bg: 'bg-orange-500',  badge: 'bg-orange-500/20 text-orange-300 ring-orange-500/40',  text: 'text-orange-100'  },
  { bg: 'bg-emerald-500', badge: 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40', text: 'text-emerald-100' },
  { bg: 'bg-purple-500',  badge: 'bg-purple-500/20 text-purple-300 ring-purple-500/40',  text: 'text-purple-100'  },
  { bg: 'bg-pink-500',    badge: 'bg-pink-500/20 text-pink-300 ring-pink-500/40',    text: 'text-pink-100'    },
  { bg: 'bg-yellow-500',  badge: 'bg-yellow-500/20 text-yellow-300 ring-yellow-500/40',  text: 'text-yellow-100'  },
];

function getSpeakerColor(speaker: number) {
  return SPEAKER_COLORS[speaker % SPEAKER_COLORS.length]!;
}

function mergeSegments(prev: Segment[], incoming: Segment[]): Segment[] {
  const result = prev.map((s) => ({ ...s }));
  for (const seg of incoming) {
    const last = result[result.length - 1];
    if (last && last.speaker === seg.speaker) {
      last.text += ' ' + seg.text;
    } else {
      result.push({ ...seg });
    }
  }
  return result;
}

function App() {
  const [status, setStatus] = useState<Status>('idle');
  const [finalSegments, setFinalSegments] = useState<Segment[]>([]);
  const [interimSegments, setInterimSegments] = useState<Segment[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const start = useCallback(async () => {
    setStatus('connecting');
    setErrorMsg('');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
    } catch (err) {
      console.error('[mic] error:', err);
      setErrorMsg('No se pudo acceder al micrófono');
      setStatus('error');
      return;
    }

    console.log('[ws] connecting to', WS_URL);
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[ws] connected — waiting for deepgram ready...');
    };

    ws.onmessage = (event) => {
      const msg: ServerMessage = JSON.parse(event.data as string);
      console.log('[ws] message:', msg);

      if (msg.type === 'ready') {
        console.log('[ws] deepgram ready — starting recorder');
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';

        const recorder = new MediaRecorder(stream, { mimeType });
        recorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
            ws.send(e.data);
          }
        };

        recorder.start(CHUNK_INTERVAL_MS);
        setStatus('recording');
      }

      if (msg.type === 'utterance_end') {
        setInterimSegments((prev) => {
          if (prev.length > 0) {
            setFinalSegments((f) => mergeSegments(f, prev));
          }
          return [];
        });
      }

      if (msg.type === 'segments') {
        if (msg.is_final) {
          setFinalSegments((prev) => mergeSegments(prev, msg.segments));
          setInterimSegments([]);
        } else {
          setInterimSegments(msg.segments);
        }
      }

      if (msg.type === 'error') {
        setErrorMsg(msg.message);
        setStatus('error');
      }
    };

    ws.onerror = (e) => {
      console.error('[ws] error:', e);
      setErrorMsg('Error de conexión con el servidor');
      setStatus('error');
    };

    ws.onclose = (e) => {
      console.log('[ws] closed', e.code, e.reason);
      setStatus('idle');
      setInterimSegments([]);
    };
  }, []);

  const stop = useCallback(() => {
    console.log('[app] stopping');
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    wsRef.current?.close();
    setStatus('idle');
    setInterimSegments([]);
  }, []);

  const clear = useCallback(() => {
    setFinalSegments([]);
    setInterimSegments([]);
  }, []);

  const isRecording = status === 'recording';
  const isConnecting = status === 'connecting';
  const hasContent = finalSegments.length > 0 || interimSegments.length > 0;

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center gap-8 p-8">
      <h1 className="text-3xl font-bold tracking-tight">Transcripción Multispeaker</h1>

      <div className="flex gap-4 items-center">
        <button
          onClick={isRecording ? stop : start}
          disabled={isConnecting}
          className={`px-10 py-3 rounded-full text-base font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
            isRecording
              ? 'bg-red-500 hover:bg-red-600'
              : 'bg-emerald-500 hover:bg-emerald-600'
          }`}
        >
          {isConnecting ? 'Conectando...' : isRecording ? 'Detener' : 'Iniciar'}
        </button>

        <button
          onClick={clear}
          className="px-6 py-3 rounded-full text-base font-semibold bg-gray-700 hover:bg-gray-600 transition-colors"
        >
          Limpiar
        </button>
      </div>

      {isRecording && (
        <div className="flex items-center gap-2 text-sm text-emerald-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Escuchando...
        </div>
      )}
      {isConnecting && (
        <div className="text-sm text-yellow-400">Conectando con el servidor...</div>
      )}
      {status === 'error' && (
        <div className="text-sm text-red-400">Error: {errorMsg}</div>
      )}

      <div className="w-full max-w-2xl bg-gray-900 rounded-2xl p-6 min-h-48 flex flex-col gap-4">
        {hasContent ? (
          <>
            {finalSegments.map((seg, i) => {
              const color = getSpeakerColor(seg.speaker);
              return (
                <div key={i} className="flex gap-3 items-start">
                  <span
                    className={`shrink-0 mt-0.5 text-xs font-bold px-2 py-0.5 rounded-full ring-1 ${color.badge}`}
                  >
                    S{seg.speaker + 1}
                  </span>
                  <p className={`leading-relaxed ${color.text}`}>{seg.text}</p>
                </div>
              );
            })}

            {interimSegments.map((seg, i) => {
              const color = getSpeakerColor(seg.speaker);
              return (
                <div key={`interim-${i}`} className="flex gap-3 items-start opacity-60">
                  <span
                    className={`shrink-0 mt-0.5 text-xs font-bold px-2 py-0.5 rounded-full ring-1 ${color.badge}`}
                  >
                    S{seg.speaker + 1}
                  </span>
                  <p className="leading-relaxed text-gray-400 italic">{seg.text}</p>
                </div>
              );
            })}
          </>
        ) : (
          <p className="text-gray-500 italic">Presiona &quot;Iniciar&quot; y comienza a hablar...</p>
        )}
      </div>
    </div>
  );
}

export default App;
