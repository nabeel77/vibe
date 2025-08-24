'use client';

import { useState } from 'react';
import ResizableFaceCam from './ResizableFaceCam';
import MoodPlaylistsPanel from './MoodPlaylistsPanel';
import type { Mood } from '@/app/lib/mood';

const MoodSection = () => {
  const [mood, setMood] = useState<Mood | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="min-h-[50vh] flex items-center justify-center">
        <ResizableFaceCam initialVh={20} onStableMood={setMood} />
      </div>

      <div>
        <MoodPlaylistsPanel currentMood={mood} />
      </div>
    </div>
  );
};

export default MoodSection;
