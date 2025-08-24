export type Mood =
  | 'happy'
  | 'sad'
  | 'neutral'
  | 'angry'
  | 'fearful'
  | 'disgusted'
  | 'surprised'
  | 'calm';

export type SpotifyMoodParams = {
  seed_genres: string[]; 
  target: {
    valence?: number;
    energy?: number;
    danceability?: number;
    acousticness?: number;
    instrumentalness?: number;
    tempo?: number; // BPM target
  };
  popularity?: { min?: number; max?: number }; 
  youtubeKeywords: string[]; 
};

export const spotifyParamsForMood = (mood: Mood): SpotifyMoodParams => {
  switch (mood) {
    case 'happy':
      return {
        seed_genres: ['happy', 'pop', 'dance', 'party', 'funk'],
        target: { valence: 0.85, energy: 0.7, danceability: 0.7, acousticness: 0.15, tempo: 120 },
        popularity: { min: 40, max: 100 },
        youtubeKeywords: ['feel good pop', 'upbeat dance', 'happy hits'],
      };
    case 'sad':
      return {
        seed_genres: ['sad', 'acoustic', 'piano', 'singer-songwriter', 'indie'],
        target: { valence: 0.2, energy: 0.35, danceability: 0.4, acousticness: 0.7, instrumentalness: 0.05, tempo: 80 },
        popularity: { min: 10, max: 90 },
        youtubeKeywords: ['sad acoustic', 'melancholic indie', 'piano ballads'],
      };
    case 'neutral':
      return {
        seed_genres: ['chill', 'lo-fi', 'indie', 'alternative', 'electropop'],
        target: { valence: 0.5, energy: 0.5, danceability: 0.55, acousticness: 0.3, tempo: 100 },
        popularity: { min: 20, max: 95 },
        youtubeKeywords: ['chill vibes', 'lofi pop', 'easy listening'],
      };
    case 'angry':
      return {
        seed_genres: ['metal', 'hard-rock', 'punk', 'rock', 'industrial'],
        target: { valence: 0.2, energy: 0.9, danceability: 0.45, acousticness: 0.05, tempo: 140 },
        popularity: { min: 20, max: 95 },
        youtubeKeywords: ['heavy metal', 'hard rock', 'angry rock'],
      };
    case 'fearful':
      return {
        seed_genres: ['ambient', 'dark-ambient', 'soundtrack', 'classical', 'minimalism'],
        target: { valence: 0.15, energy: 0.3, danceability: 0.2, acousticness: 0.6, instrumentalness: 0.5, tempo: 70 },
        popularity: { min: 5, max: 80 },
        youtubeKeywords: ['dark ambient', 'cinematic tense', 'moody soundtrack'],
      };
    case 'disgusted':
      return {
        seed_genres: ['industrial', 'electro', 'hardstyle', 'techno', 'alt-metal'],
        target: { valence: 0.15, energy: 0.8, danceability: 0.55, acousticness: 0.05, tempo: 128 },
        popularity: { min: 10, max: 90 },
        youtubeKeywords: ['industrial techno', 'gritty electro', 'dark club'],
      };
    case 'surprised':
      return {
        seed_genres: ['edm', 'electropop', 'future-bass', 'house', 'dance'],
        target: { valence: 0.7, energy: 0.8, danceability: 0.75, acousticness: 0.1, tempo: 125 },
        popularity: { min: 30, max: 100 },
        youtubeKeywords: ['edm bangers', 'surprise drops', 'festival hits'],
      };
    default:
      return {
        seed_genres: ['pop'],
        target: { valence: 0.5, energy: 0.5, danceability: 0.5 },
        youtubeKeywords: ['pop hits'],
      };
  }
};
