'use client';

import { useState } from 'react';
import FaceEmotionCam from './FaceEmotionCam';
import MoodPlaylistsPanel from './MoodPlaylistsPanel';
import type { Mood } from '@/app/lib/mood';

const MoodSection = () => {
  const [mood, setMood] = useState<Mood | null>(null);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur p-4 md:p-6 shadow-[0_10px_40px_rgba(0,0,0,0.25)]">
        <h2 className="text-xl font-semibold mb-3">Real-time Emotion Camera</h2>
        <FaceEmotionCam onStableMood={setMood} />
      </div>

      <MoodPlaylistsPanel currentMood={mood} />
    </div>
  );
};

export default MoodSection;
