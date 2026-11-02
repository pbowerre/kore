import React from 'react';
import { Composition } from 'remotion';
import { KorePitchDeckVideo } from './KorePitchDeckVideo';
import './style.css';

export const Root: React.FC = () => {
  return (
    <>
      <Composition
        id="KorePitchDeck"
        component={KorePitchDeckVideo}
        durationInFrames={2400}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{}}
      />
    </>
  );
};
