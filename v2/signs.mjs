// Reads our QR signs from the camera picture, on the phone.
import { parseSign } from './guide.mjs';

const canvas = document.createElement('canvas');

// Returns { id, centred } or null. centred: the student is looking straight at the sign.
export function readSign(video) {
  if (video.readyState < 2) return null;
  const scale = Math.min(1, 480 / video.videoWidth);
  canvas.width = video.videoWidth * scale;
  canvas.height = video.videoHeight * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
  const id = code && parseSign(code.data);
  if (!id) return null;
  const { topLeftCorner: a, bottomRightCorner: b } = code.location;
  return { id, centred: Math.abs((a.x + b.x) / 2 / image.width - 0.5) < 0.2 };
}
