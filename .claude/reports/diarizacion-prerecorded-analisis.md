# Análisis: Diarización con Pre-recorded Simulado

## Idea propuesta
Grabar audio en vivo → cada 3s enviar chunk como petición pre-recorded → mejor diarización que streaming puro.

## Correcto
- Pre-recorded tiene más contexto por chunk vs streaming
- Deepgram procesa cada chunk completo, no fragmentado en tiempo real

## Problema crítico
Cada petición de 3s es **independiente** → diarización reinicia por chunk:
- Chunk 1: `Speaker 0, Speaker 1`
- Chunk 2: `Speaker 0, Speaker 1` ← otro Speaker 0, sin continuidad

Sin identidad de speaker entre chunks → diarización rota entre segmentos.

## Por qué pre-recorded es mejor (en general)
Envías TODO el audio de una vez → Deepgram ve contexto global → agrupa speakers correctamente.
Con chunks de 3s se pierde exactamente ese beneficio.

## Comparativa de enfoques

| Enfoque | Diarización | Latencia |
|---|---|---|
| Streaming puro | Mala | Baja |
| Chunks 3s pre-recorded | Media (sin continuidad) | Media |
| Chunks grandes 30-60s | Mejor | Alta |
| Audio completo al final | Óptima | Muy alta |
| Híbrido: stream + re-procesar al final | Óptima | Media |

## Enfoque recomendado: Híbrido

1. Stream en vivo → mostrar texto en tiempo real (UX)
2. Al terminar → enviar audio completo como pre-recorded
3. Reemplazar resultado con versión final (diarización correcta)

Este enfoque da lo mejor de ambos mundos: respuesta inmediata + diarización de calidad al final.
