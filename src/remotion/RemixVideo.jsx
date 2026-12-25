import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  useCurrentFrame,
} from 'remotion';
import { Audio } from '@remotion/media';

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

function getMotionStyle(layer, frame, fps) {
  const motion = layer.motion || { preset: 'none', startFrame: 0, durationFrames: 24 };
  const preset = motion.preset || 'none';
  if (preset === 'none') {
    return { opacity: 1, transform: 'none', clipPath: 'none', reveal: 1 };
  }

  const start = Math.max(0, Number(motion.startFrame) || 0);
  const duration = Math.max(1, Number(motion.durationFrames) || Math.round(0.8 * fps));
  const raw = clamp((frame - start) / duration);
  const eased = 1 - Math.pow(1 - raw, 3);
  let opacity = 1;
  let x = 0;
  let y = 0;
  let scale = 1;
  let reveal = eased;

  if (preset === 'fade') opacity = eased;
  if (preset === 'fade-up') { opacity = eased; y = (1 - eased) * 28; }
  if (preset === 'slide-left') { opacity = eased; x = (1 - eased) * 48; }
  if (preset === 'slide-right') { opacity = eased; x = (eased - 1) * 48; }
  if (preset === 'zoom-in') { opacity = eased; scale = 0.82 + 0.18 * eased; }
  if (preset === 'pop') {
    opacity = eased;
    scale = (0.72 + 0.28 * eased) * (1 + Math.sin(raw * Math.PI) * 0.07);
  }
  if (preset === 'wipe' || preset === 'typewriter') reveal = preset === 'typewriter' ? raw : eased;
  if (preset === 'float') y = Math.sin(((frame - start) / Math.max(1, duration)) * Math.PI * 2) * 5;
  if (preset === 'blink') opacity = frame < start ? 0 : (Math.floor(((frame - start) / duration) * 2) % 2 === 0 ? 1 : 0);

  const clipPath = preset === 'wipe' || preset === 'typewriter'
    ? `inset(0 ${(1 - reveal) * 100}% 0 0)`
    : 'none';

  return {
    opacity,
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath,
    reveal,
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// Read word highlights; each entry colors every match of its text inside a line.
function readHighlights(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item) => ({
      text: String(item?.text || ''),
      color: HEX_COLOR.test(String(item?.color || '')) ? String(item.color) : '#d5f36a',
    }))
    .filter((item) => item.text.trim());
}

function splitHighlightRuns(line, highlights, baseColor) {
  const text = String(line);
  if (!highlights.length) return [{ text, color: baseColor }];
  const lower = text.toLowerCase();
  const marks = new Array(text.length).fill(null);
  for (const item of highlights) {
    const needle = item.text.toLowerCase();
    if (!needle) continue;
    let from = 0;
    while (from <= lower.length - needle.length) {
      const at = lower.indexOf(needle, from);
      if (at < 0) break;
      for (let i = at; i < at + needle.length; i++) if (!marks[i]) marks[i] = item.color;
      from = at + needle.length;
    }
  }
  const runs = [];
  for (let i = 0; i < text.length; i++) {
    const color = marks[i] || baseColor;
    const last = runs[runs.length - 1];
    if (last && last.color === color) last.text += text[i];
    else runs.push({ text: text[i], color });
  }
  return runs.length ? runs : [{ text: '', color: baseColor }];
}

function Layer({ layer, frame, fps }) {
  const isText = layer?.type === 'text';
  const originalText = String(layer?.text || '');
  const lines = originalText.split('\n');
  const width = Math.max(1, Number(layer?.w) || 1);
  const fontSize = Math.max(8, Number(layer?.size) || 30);
  const fontFamily = layer?.font || 'Arial, sans-serif';
  const fontWeight = layer?.bold ? 700 : 500;
  const alignment = layer?.align || 'left';
  const lineHeight = Number(layer?.lineHeight) || 1.05;
  const letterSpacing = Number(layer?.letterSpacing) || 0;
  const highlights = useMemo(() => readHighlights(layer?.highlights), [layer?.highlights]);
  const lineScales = useMemo(() => {
    if (!isText || typeof document === 'undefined') return lines.map(() => 1);
    const measureCanvas = document.createElement('canvas');
    const measureContext = measureCanvas.getContext('2d');
    if (!measureContext) return lines.map(() => 1);
    measureContext.font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
    return lines.map((line) => {
      const measured = measureContext.measureText(line).width + Math.max(0, line.length - 1) * letterSpacing;
      return measured > 0 ? Math.min(1, width / measured) : 1;
    });
  }, [isText, originalText, fontFamily, fontWeight, fontSize, letterSpacing, width]);

  if (!layer || layer.hidden) return null;
  const motion = getMotionStyle(layer, frame, fps);
  const x = Number(layer.x) || 0;
  const y = Number(layer.y) || 0;
  const height = Math.max(1, Number(layer.h) || 1);
  const opacity = clamp(Number(layer.opacity ?? 1));
  const common = {
    position: 'absolute',
    left: x,
    top: y,
    width,
    height: layer.type === 'text' ? 'auto' : height,
    opacity: opacity * motion.opacity,
    transform: motion.transform,
    transformOrigin: 'center center',
    clipPath: motion.clipPath,
  };

  if (layer.type === 'text') {
    return (
      <div
        style={{
          ...common,
          color: layer.color || '#171816',
          fontFamily,
          fontSize,
          fontWeight,
          fontStyle: layer.italic ? 'italic' : 'normal',
          textAlign: alignment,
          lineHeight,
          letterSpacing,
          whiteSpace: 'pre',
          overflow: 'hidden',
          textShadow: layer.shadow || 'none',
        }}
      >
        {lines.map((line, index) => (
          <div key={index} style={{ height: fontSize * lineHeight, width: '100%', textAlign: alignment, whiteSpace: 'pre', overflow: 'hidden' }}>
            <span style={{ display: 'inline-block', transform: `scaleX(${lineScales[index] ?? 1})`, transformOrigin: alignment === 'center' ? 'center center' : alignment === 'right' ? 'right center' : 'left center' }}>
              {splitHighlightRuns(line, highlights, layer.color || '#171816').map((run, runIndex) => (
                <span key={runIndex} style={{ color: run.color }}>{run.text}</span>
              ))}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (layer.type === 'cover' || layer.type === 'rect') {
    return <div style={{ ...common, backgroundColor: layer.color || '#fff' }} />;
  }

  if (layer.type === 'ellipse') {
    return <div style={{ ...common, backgroundColor: layer.color || '#fff', borderRadius: '50%' }} />;
  }

  if (layer.type === 'line') {
    const lineWidth = Math.max(1, Number(layer.thickness) || 3);
    return (
      <svg style={{ ...common, overflow: 'visible' }} width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <line x1="0" y1="0" x2={width} y2={height} stroke={layer.color || '#111'} strokeWidth={lineWidth} />
      </svg>
    );
  }

  return null;
}

export const RemixVideo = ({ project }) => {
  const frame = useCurrentFrame();
  const fps = Math.max(1, Number(project?.fps) || 30);
  const audio = project?.audio || {};
  const volume = clamp(Number(audio.volume ?? 0.45));
  const fadeInFrames = Math.max(1, Math.round((Number(audio.fadeInSeconds) || 0.25) * fps));
  const fadeOutFrames = Math.max(1, Math.round((Number(audio.fadeOutSeconds) || 0.4) * fps));
  const totalFrames = Math.max(1, Math.round((Number(project?.durationSeconds) || 6) * fps));
  // The song can start at a later point than 0 seconds.
  const audioStartFrames = Math.max(0, Math.round((Number(audio.startSeconds) || 0) * fps));
  const fadeInVolume = interpolate(frame, [0, fadeInFrames], [0, volume], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const fadeOutVolume = interpolate(frame, [Math.max(0, totalFrames - fadeOutFrames), totalFrames], [volume, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const audioVolume = Math.min(volume, fadeInVolume, fadeOutVolume);

  // The design area is placed inside the export frame. The fit mode decides how the
  // design covers the frame, so no empty bars stay visible in the video.
  const sourceWidth = Math.max(1, Number(project?.width) || 1080);
  const sourceHeight = Math.max(1, Number(project?.height) || 1920);
  const outputWidth = Math.max(1, Number(project?.exportWidth) || sourceWidth);
  const outputHeight = Math.max(1, Number(project?.exportHeight) || sourceHeight);
  const fit = ['stretch', 'blur', 'crop'].includes(project?.backgroundFit) ? project.backgroundFit : 'blur';
  const uniformScale = fit === 'crop'
    ? Math.max(outputWidth / sourceWidth, outputHeight / sourceHeight)
    : Math.min(outputWidth / sourceWidth, outputHeight / sourceHeight);
  const scaleX = fit === 'stretch' ? outputWidth / sourceWidth : uniformScale;
  const scaleY = fit === 'stretch' ? outputHeight / sourceHeight : uniformScale;
  const offsetX = (outputWidth - sourceWidth * scaleX) / 2;
  const offsetY = (outputHeight - sourceHeight * scaleY) / 2;

  return (
    <AbsoluteFill style={{ backgroundColor: project?.backgroundColor || '#f7f4ec', overflow: 'hidden' }}>
      {fit === 'blur' && project?.backgroundSrc ? (
        <Img
          src={project.backgroundSrc}
          style={{
            position: 'absolute',
            inset: 0,
            width: outputWidth,
            height: outputHeight,
            objectFit: 'cover',
            filter: 'blur(30px)',
            transform: 'scale(1.1)',
          }}
        />
      ) : null}
      <div style={{ position: 'absolute', left: offsetX, top: offsetY, width: sourceWidth, height: sourceHeight, transform: `scale(${scaleX}, ${scaleY})`, transformOrigin: 'top left' }}>
        {project?.backgroundSrc ? (
          <Img src={project.backgroundSrc} style={{ position: 'absolute', inset: 0, width: sourceWidth, height: sourceHeight, objectFit: 'fill' }} />
        ) : null}
        {Array.isArray(project?.layers) ? project.layers.map((layer) => (
          <Layer key={layer.id} layer={layer} frame={frame} fps={fps} />
        )) : null}
      </div>
      {project?.audioSrc ? <Audio src={project.audioSrc} volume={audioVolume} loop trimBefore={audioStartFrames} /> : null}
    </AbsoluteFill>
  );
};
