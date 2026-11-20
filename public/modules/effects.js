export const advancedValue = (box, key, fallback) => Number.isFinite(Number(box?.[key])) ? Number(box[key]) : fallback;

export function drawSquareBar(target, x1, y1, x2, y2, thickness) {
  const length = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  const normalX = -(y2 - y1) / length * thickness / 2;
  const normalY = (x2 - x1) / length * thickness / 2;
  target.beginPath();
  target.moveTo(x1 + normalX, y1 + normalY);
  target.lineTo(x2 + normalX, y2 + normalY);
  target.lineTo(x2 - normalX, y2 - normalY);
  target.lineTo(x1 - normalX, y1 - normalY);
  target.closePath();
  target.fill();
}

export function pixelBlockSize(box, renderScale) {
  const frequency = advancedValue(box, "pixelFrequency", 100);
  return Math.max(2, Math.round((24 - frequency / 9) * renderScale));
}

export function tileNoise(x, y, seed = 0) {
  const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return value - Math.floor(value);
}

export function drawAdvancedPixelate(target, source, width, height, block, box) {
  target.imageSmoothingEnabled = false;
  target.drawImage(source, 0, 0, source.width, source.height, 0, 0, width, height);
  const shape = box.pixelShape || "square";
  const irregularity = advancedValue(box, "pixelIrregularity", 0);
  if (shape === "square" && irregularity <= 0) return;
  const pixels = source.getContext("2d").getImageData(0, 0, source.width, source.height).data;
  const jitter = block * irregularity / 180;
  for (let row = 0, y = 0; y < height; row++, y += block) {
    for (let column = 0, x = 0; x < width; column++, x += block) {
      const sampleX = Math.min(source.width - 1, Math.floor((x + block / 2) / block));
      const sampleY = Math.min(source.height - 1, Math.floor((y + block / 2) / block));
      const offset = (sampleY * source.width + sampleX) * 4;
      target.fillStyle = `rgb(${pixels[offset]}, ${pixels[offset + 1]}, ${pixels[offset + 2]})`;
      const centerX = x + block / 2;
      const centerY = y + block / 2;
      target.beginPath();
      if (shape === "circle") {
        target.arc(centerX, centerY, block * .72, 0, Math.PI * 2);
      } else if (shape === "diamond") {
        const radius = block * .74;
        target.moveTo(centerX, centerY - radius);
        target.lineTo(centerX + radius, centerY);
        target.lineTo(centerX, centerY + radius);
        target.lineTo(centerX - radius, centerY);
        target.closePath();
      } else {
        const corner = (index) => (tileNoise(column, row, index) - .5) * jitter;
        target.moveTo(x + corner(1), y + corner(2));
        target.lineTo(x + block + corner(3), y + corner(4));
        target.lineTo(x + block + corner(5), y + block + corner(6));
        target.lineTo(x + corner(7), y + block + corner(8));
        target.closePath();
      }
      target.fill();
    }
  }
}
