export type Mood =
  | "neutral"
  | "happy"
  | "sad"
  | "angry"
  | "fearful"
  | "disgusted"
  | "surprised";

export function spotifyParamsForMood(mood: Mood) {
  switch (mood) {
    case "happy":
      return { seed_genres: ["pop", "dance", "party"], valence: 0.85, energy: 0.7, danceability: 0.7 };
    case "sad":
      return { seed_genres: ["acoustic", "piano", "singer-songwriter"], valence: 0.2, energy: 0.3, acousticness: 0.6 };
    case "angry":
      return { seed_genres: ["metal", "hard-rock", "punk"], energy: 0.9, valence: 0.3 };
    case "fearful":
      return { seed_genres: ["ambient", "electronic"], valence: 0.25, energy: 0.4 };
    case "disgusted":
      return { seed_genres: ["alt-rock", "grunge"], valence: 0.3, energy: 0.6 };
    case "surprised":
      return { seed_genres: ["edm", "electropop"], valence: 0.7, energy: 0.8, danceability: 0.7 };
    default:
      return { seed_genres: ["pop", "indie"], valence: 0.5, energy: 0.5 };
  }
}
