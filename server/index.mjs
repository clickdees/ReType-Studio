import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const storageDir = path.join(rootDir, 'storage');
const assetsDir = path.join(storageDir, 'assets');
const exportsDir = path.join(storageDir, 'exports');
const remotionEntry = path.join(rootDir, 'src', 'remotion', 'entry.jsx');
const port = Number(process.env.RENDER_PORT || 3001);

await fs.mkdir(assetsDir, { recursive: true });
await fs.mkdir(exportsDir, { recursive: true });

const app = express();
const jobs = new Map();
let serveUrlPromise;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, assetsDir),
  filename: (_req, file, cb) => {
    const safeName = path.basename(file.originalname || 'asset').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-90);
    cb(null, `${randomUUID()}-${safeName}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'background' && !file.mimetype.startsWith('image/')) {
      return cb(new Error('The background upload must be an image.'));
    }
    if (file.fieldname === 'audio' && !file.mimetype.startsWith('audio/')) {
      return cb(new Error('The music upload must be an audio file.'));
    }
    cb(null, true);
  },
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  next();
});
app.use('/assets', express.static(assetsDir, { fallthrough: false, maxAge: '1h' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, renderer: 'remotion', version: '4.0.551' }));

async function getServeUrl() {
  if (!serveUrlPromise) {
    serveUrlPromise = bundle({ entryPoint: remotionEntry });
  }
  return serveUrlPromise;
}

function validateProject(project, backgroundFile) {
  if (!project || typeof project !== 'object') throw new Error('Missing project data.');
  if (!backgroundFile) throw new Error('Please attach the design background image.');
  const width = Number(project.width);
  const height = Number(project.height);
  const exportWidth = Number(project.exportWidth || project.width);
  const exportHeight = Number(project.exportHeight || project.height);
  const duration = Number(project.durationSeconds);
  const fps = Number(project.fps);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16 || width > 2160 || height > 2160) {
    throw new Error('Canvas dimensions must be between 16 and 2160 pixels.');
  }
  if (!Number.isFinite(exportWidth) || !Number.isFinite(exportHeight) || exportWidth < 16 || exportHeight < 16 || exportWidth > 2160 || exportHeight > 2160) {
    throw new Error('Export dimensions must be between 16 and 2160 pixels.');
  }
  if (!Number.isFinite(duration) || duration < 1 || duration > 60) throw new Error('Video duration must be between 1 and 60 seconds.');
  if (![24, 30, 60].includes(fps)) throw new Error('Choose 24, 30 or 60 FPS.');
  if (!Array.isArray(project.layers) || project.layers.length > 300) throw new Error('Project must contain no more than 300 layers.');
}

app.post('/api/render', upload.fields([{ name: 'background', maxCount: 1 }, { name: 'audio', maxCount: 1 }]), async (req, res) => {
  let backgroundFile = req.files?.background?.[0];
  let audioFile = req.files?.audio?.[0];
  let project;
  try {
    project = JSON.parse(req.body.project || '{}');
    validateProject(project, backgroundFile);
  } catch (error) {
    if (backgroundFile) await fs.rm(backgroundFile.path, { force: true }).catch(() => {});
    if (audioFile) await fs.rm(audioFile.path, { force: true }).catch(() => {});
    return res.status(400).json({ error: error.message || 'Invalid project.' });
  }

  const id = randomUUID();
  const outputPath = path.join(exportsDir, `${id}.mp4`);
  const backgroundSrc = `http://127.0.0.1:${port}/assets/${encodeURIComponent(path.basename(backgroundFile.path))}`;
  const audioSrc = audioFile
    ? `http://127.0.0.1:${port}/assets/${encodeURIComponent(path.basename(audioFile.path))}`
    : '';
  const inputProps = {
    project: {
      width: Number(project.width),
      height: Number(project.height),
      exportWidth: Number(project.exportWidth || project.width),
      exportHeight: Number(project.exportHeight || project.height),
      fps: Number(project.fps),
      durationSeconds: Number(project.durationSeconds),
      backgroundSrc,
      audioSrc,
      backgroundColor: project.backgroundColor || '#f7f4ec',
      backgroundFit: ['stretch', 'blur', 'crop'].includes(project.backgroundFit) ? project.backgroundFit : 'blur',
      layers: project.layers,
      audio: {
        volume: Math.max(0, Math.min(1, Number(project.audio?.volume ?? 0.45))),
        startSeconds: Math.max(0, Math.min(3600, Number(project.audio?.startSeconds) || 0)),
        fadeInSeconds: 0.25,
        fadeOutSeconds: 0.4,
      },
    },
  };

  jobs.set(id, { id, status: 'queued', progress: 0.02, stage: 'Preparing renderer', outputPath, createdAt: Date.now() });
  res.status(202).json({ id, status: 'queued' });

  void (async () => {
    const job = jobs.get(id);
    try {
      job.status = 'rendering';
      const serveUrl = await getServeUrl();
      const composition = await selectComposition({ serveUrl, id: 'RemixVideo', inputProps });
      await renderMedia({
        composition,
        serveUrl,
        codec: 'h264',
        outputLocation: outputPath,
        inputProps,
        pixelFormat: 'yuv420p',
        audioCodec: audioSrc ? 'aac' : undefined,
        onProgress: ({ progress }) => {
          job.progress = Math.max(0.03, Math.min(0.99, progress));
          job.stage = 'Rendering frames';
        },
        chromiumOptions: { enableMultiProcessOnLinux: true },
      });
      job.progress = 1;
      job.stage = 'Ready to download';
      job.status = 'completed';
    } catch (error) {
      console.error(`Render ${id} failed:`, error);
      job.status = 'failed';
      job.error = error?.message || 'Video rendering failed.';
      job.stage = 'Failed';
      await fs.rm(outputPath, { force: true }).catch(() => {});
    }
  })();
});

app.get('/api/render/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Render job not found.' });
  res.json({ id: job.id, status: job.status, progress: job.progress, stage: job.stage, error: job.error || null });
});

app.get('/api/render/:id/download', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== 'completed') return res.status(404).json({ error: 'The video is not ready yet.' });
  try {
    await fs.access(job.outputPath);
    res.download(job.outputPath, 'remix-studio-export.mp4');
  } catch {
    res.status(404).json({ error: 'The exported MP4 could not be found.' });
  }
});

const distDir = path.join(rootDir, 'dist');
app.use(express.static(distDir));
app.get(/^(?!\/api(?:\/|$)|\/assets(?:\/|$)).*/, async (_req, res, next) => {
  try {
    await fs.access(path.join(distDir, 'index.html'));
    res.sendFile(path.join(distDir, 'index.html'));
  } catch {
    next();
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(400).json({ error: error.message || 'Upload failed.' });
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Remix Studio render server listening on http://localhost:${port}`);
});
