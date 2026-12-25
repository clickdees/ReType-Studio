import React from 'react';
import { Composition } from 'remotion';
import { RemixVideo } from './RemixVideo.jsx';
import './fonts.css';

const defaults = {
  project: {
    width: 1080,
    height: 1920,
    exportWidth: 1080,
    exportHeight: 1920,
    backgroundFit: 'blur',
    backgroundColor: '#f7f4ec',
    fps: 30,
    durationSeconds: 6,
    layers: [],
    backgroundSrc: '',
    audioSrc: '',
    audio: { volume: 0.45, startSeconds: 0, fadeInSeconds: 0.25, fadeOutSeconds: 0.4 },
  },
};

export const RemotionRoot = () => (
  <Composition
    id="RemixVideo"
    component={RemixVideo}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={180}
    defaultProps={defaults}
    calculateMetadata={({ props }) => {
      const project = props.project || {};
      const fps = Math.max(1, Math.min(60, Number(project.fps) || 30));
      const durationSeconds = Math.max(1, Math.min(60, Number(project.durationSeconds) || 6));
      const width = Math.max(16, Math.min(2160, Math.round(Number(project.exportWidth) || Number(project.width) || 1080)));
      const height = Math.max(16, Math.min(2160, Math.round(Number(project.exportHeight) || Number(project.height) || 1920)));
      return {
        fps,
        width,
        height,
        durationInFrames: Math.max(1, Math.round(durationSeconds * fps)),
      };
    }}
  />
);
