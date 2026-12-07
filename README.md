# MathVideo Studio (`lecturecut`)

Herramienta web local, reutilizable y **no destructiva** para editar vídeos educativos de matemáticas (~350 MB, ~20 min) de forma semiautomática.

## Stack
- **Backend**: Python 3.12 + FastAPI + FFmpeg (`h264_nvenc` / `libx264`) + `faster-whisper` (CUDA `float16` / CPU `int8`) + Playwright + KaTeX local.
- **Frontend**: Vite + React + TypeScript + TailwindCSS + `wavesurfer.js` + KaTeX.

## Uso rápido

1. Copia tus vídeos originales en `lectures/videos_input/`.
2. Arranca backend y frontend juntos:
   ```bash
   ./scripts/dev.sh
   ```
3. Abre **http://localhost:5173** en tu navegador.
   - Selecciona un vídeo de `lectures/videos_input/` para generar el proxy ligero 720p, la forma de onda y detectar silencios.
   - Edita silencios en el timeline con un clic, transcribe con `faster-whisper`, añade fórmulas KaTeX arrastrables y guarda tus presets en `lectures/presets/`.
   - Usa **Exportar prueba (60s)** o **Exportar vídeo final** para renderizar sobre el archivo original en `lectures/videos_output/`.

## Tests

```bash
PYTHONPATH=backend ./venv/bin/pytest -v backend/tests/
npm --prefix frontend run build
```
