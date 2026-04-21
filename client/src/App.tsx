import { useState, useRef, useCallback } from 'react';

const WS_URL = 'ws://localhost:3001';

type Status = 'idle' | 'connecting' | 'recording' | 'error';

interface Segment {
  speaker: number;
  text: string;
}

type ServerMessage =
  | { type: 'ready'; chunkInterval: number }
  | { type: 'segments'; segments: Segment[] }
  | { type: 'error'; message: string };

const SPEAKER_COLORS: { bg: string; badge: string; text: string }[] = [
  { bg: 'bg-blue-500',    badge: 'bg-blue-500/20 text-blue-300 ring-blue-500/40',       text: 'text-blue-100'    },
  { bg: 'bg-orange-500',  badge: 'bg-orange-500/20 text-orange-300 ring-orange-500/40',  text: 'text-orange-100'  },
  { bg: 'bg-emerald-500', badge: 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40', text: 'text-emerald-100' },
  { bg: 'bg-purple-500',  badge: 'bg-purple-500/20 text-purple-300 ring-purple-500/40',  text: 'text-purple-100'  },
  { bg: 'bg-pink-500',    badge: 'bg-pink-500/20 text-pink-300 ring-pink-500/40',        text: 'text-pink-100'    },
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
  const [segments, setSegments] = useState<Segment[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startRecordingCycle = useCallback(
    (stream: MediaStream, ws: WebSocket, chunkInterval: number) => {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';

      const startChunk = () => {
        const recorder = new MediaRecorder(stream, { mimeType });
        recorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
            ws.send(e.data);
          }
        };

        recorder.start();
      };

      startChunk();

      intervalRef.current = setInterval(() => {
        recorderRef.current?.stop();
        startChunk();
      }, chunkInterval);

      setStatus('recording');
    },
    [],
  );

  const start = useCallback(async () => {
    setStatus('connecting');
    setErrorMsg('');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
    } catch (err) {
      console.error('[mic] error:', err);
      setErrorMsg('No se pudo acceder al micrófono');
      setStatus('error');
      return;
    }

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const msg: ServerMessage = JSON.parse(event.data as string);
      console.log('[ws] message:', msg);

      if (msg.type === 'ready') {
        startRecordingCycle(stream, ws, msg.chunkInterval);
      }

      if (msg.type === 'segments') {
        setSegments((prev) => mergeSegments(prev, msg.segments));
      }

      if (msg.type === 'error') {
        setErrorMsg(msg.message);
        setStatus('error');
      }
    };

    ws.onerror = () => {
      setErrorMsg('Error de conexión con el servidor');
      setStatus('error');
    };

    ws.onclose = () => {
      setStatus('idle');
    };
  }, [startRecordingCycle]);

  const stop = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    wsRef.current?.close();
    setStatus('idle');
  }, []);

  const clear = useCallback(() => {
    setSegments([]);
  }, []);

  const isRecording = status === 'recording';
  const isConnecting = status === 'connecting';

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
        {segments.length > 0 ? (
          segments.map((seg, i) => {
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
          })
        ) : (
          <p className="text-gray-500 italic">Presiona &quot;Iniciar&quot; y comienza a hablar...</p>
        )}
      </div>
    </div>
  );
}

export default App;
