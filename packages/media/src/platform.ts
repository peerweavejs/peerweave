import { MediaError } from "./errors.js";
import type { MediaPlatform } from "./types.js";

function devices() {
  const api = globalThis.navigator?.mediaDevices;
  if (!api) throw new MediaError("UNAVAILABLE", "mediaDevices");
  return api;
}

export const browserMedia: MediaPlatform = {
  userMedia: (constraints) => devices().getUserMedia(constraints),
  displayMedia: (options) => {
    const api = devices();
    // Phone browsers offer cameras without screen capture.
    if (!api.getDisplayMedia) throw new MediaError("UNAVAILABLE", "getDisplayMedia");
    return api.getDisplayMedia(options);
  },
  devices: () => devices().enumerateDevices(),
};
