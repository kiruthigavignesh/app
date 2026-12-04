/**
 * Features that exist in the code but are switched off for now.
 * `mic`: microphone recording. Off because the user's microphones currently deliver silence in Windows;
 * flip to true once Windows "Test your microphone" shows a moving bar.
 */
export const FEATURES = {
  mic: false,
} as const;
