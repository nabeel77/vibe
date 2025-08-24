'use client';

import { useEffect, useState } from 'react';

type Item = {
  id: string;
  provider: 'SPOTIFY' | 'YOUTUBE';
  url: string;
  mood: string;
  title: string;
  itemCount: number;
  reused: boolean;
  createdAt: string;
};

const RecentPlaylists = () => {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const go = async () => {
      try {
        const res = await fetch('/api/playlists/recent', { cache: 'no-store' });
        const data = await res.json();
        setItems(data.items ?? []);
      } finally {
        setLoading(false);
      }
    };
    void go();
  }, []);

  if (loading) return <p className="text-white/70 text-sm">Loading recent playlists…</p>;
  if (items.length === 0) return <p className="text-white/70 text-sm">No recent playlists yet.</p>;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((p) => (
        <a
          key={p.id}
          href={p.url}
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-white/15 bg-white/10 backdrop-blur p-3 hover:bg-white/20 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs rounded-full px-2 py-0.5 bg-white/20">{p.provider}</span>
            <span className="text-[10px] text-white/70">
              {new Date(p.createdAt).toLocaleDateString()}
            </span>
          </div>
          <div className="mt-1 font-semibold line-clamp-1">{p.title}</div>
          <div className="text-white/80 text-xs">
            mood: {p.mood} · items: {p.itemCount} {p.reused ? '(reused)' : ''}
          </div>
        </a>
      ))}
    </div>
  );
};

export default RecentPlaylists;
