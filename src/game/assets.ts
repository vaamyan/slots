import { Assets, Texture } from 'pixi.js';
import { SymbolId } from '../types/rgs';

export interface ArticulatedStrikerTextures {
  body: Texture;
  kickLeg: Texture;
  width: number;
  height: number;
  hipX: number;
  hipY: number;
}

export interface GameAssets {
  stadiumBg: Texture;
  penaltyBg: Texture;
  striker: ArticulatedStrikerTextures;
  goalkeeper: Texture;
  symbols: Record<SymbolId, Texture>;
}

const STADIUM_BG_PATH = '/assets/stadium-bg.jpg';
const PENALTY_BG_PATH = '/assets/penalty-bg.jpg';
const STRIKER_HERO_PATH = '/assets/striker-hero.jpg';
const GOALKEEPER_PATH = '/assets/goalkeeper.jpg';

const CUTOUT_SYMBOL_PATHS: Readonly<Record<'TROPHY' | 'BALL' | 'BOOTS' | 'GLOVES' | 'JERSEY', string>> = {
  TROPHY: '/assets/symbol-trophy.jpg',
  BALL: '/assets/symbol-ball.jpg',
  BOOTS: '/assets/symbol-boots.jpg',
  GLOVES: '/assets/symbol-gloves.jpg',
  JERSEY: '/assets/symbol-jersey.jpg',
};

const SVG_SYMBOL_PATHS: Readonly<Record<'MEDAL' | 'SHIELD', string>> = {
  MEDAL: '/assets/symbol-medal.svg',
  SHIELD: '/assets/symbol-shield.svg',
};

function requireTexture(map: Record<string, Texture>, path: string): Texture {
  const texture = map[path];
  if (!texture) {
    throw new Error(`Missing loaded texture: ${path}`);
  }
  return texture;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function createChromaKeyedCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D context');
  }

  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const magentaExcess = Math.min(r, b) - g;

    if (magentaExcess > 60) {
      data[i + 3] = 0;
    } else if (magentaExcess > 20) {
      const factor = 1 - (magentaExcess - 20) / 40;
      data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, factor)));
      data[i] = Math.min(r, g + 26);
      data[i + 2] = Math.min(b, g + 26);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

async function loadCircularMedallionSymbol(url: string, rimHex: string): Promise<Texture> {
  const img = await loadImage(url);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.455;

  ctx.save();
  ctx.shadowColor = 'rgba(12, 2, 18, 0.78)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1b0724';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.clip();
  const zoom = 1.14;
  const drawSize = size * zoom;
  ctx.drawImage(img, (size - drawSize) / 2, (size - drawSize) / 2, drawSize, drawSize);
  ctx.restore();

  const rimGrad = ctx.createLinearGradient(0, 0, size, size);
  rimGrad.addColorStop(0, '#ffffff');
  rimGrad.addColorStop(0.22, '#fef08a');
  rimGrad.addColorStop(0.5, rimHex);
  rimGrad.addColorStop(0.8, '#fde047');
  rimGrad.addColorStop(1, '#78350f');

  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.lineWidth = 10;
  ctx.strokeStyle = rimGrad;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#5c2c06';
  ctx.stroke();

  return Texture.from(canvas);
}

async function loadChromaKeyTexture(url: string): Promise<Texture> {
  const img = await loadImage(url);
  return Texture.from(createChromaKeyedCanvas(img));
}

async function loadArticulatedStriker(url: string): Promise<ArticulatedStrikerTextures> {
  const img = await loadImage(url);
  const source = createChromaKeyedCanvas(img);
  const w = source.width;
  const h = source.height;

  const bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = w;
  bodyCanvas.height = h;
  const bodyCtx = bodyCanvas.getContext('2d')!;
  bodyCtx.drawImage(source, 0, 0);

  const legCanvas = document.createElement('canvas');
  legCanvas.width = w;
  legCanvas.height = h;
  const legCtx = legCanvas.getContext('2d')!;
  legCtx.drawImage(source, 0, 0);

  const bodyData = bodyCtx.getImageData(0, 0, w, h);
  const legData = legCtx.getImageData(0, 0, w, h);

  const seamX = (yNorm: number) => 0.47 + (yNorm - 0.5) * 0.14;
  const topCutoff = 0.445;

  for (let y = 0; y < h; y++) {
    const yNorm = y / h;
    const splitX = seamX(yNorm);

    for (let x = 0; x < w; x++) {
      const xNorm = x / w;
      const idx = (y * w + x) * 4 + 3;

      const isLegRegion = yNorm > topCutoff && xNorm < splitX;
      const nearSeam = yNorm > topCutoff - 0.025 && Math.abs(xNorm - splitX) < 0.024;

      if (isLegRegion) {
        if (!nearSeam) {
          bodyData.data[idx] = 0;
        }
      } else {
        if (!nearSeam || yNorm <= topCutoff) {
          legData.data[idx] = 0;
        }
      }
    }
  }

  bodyCtx.putImageData(bodyData, 0, 0);
  legCtx.putImageData(legData, 0, 0);

  return {
    body: Texture.from(bodyCanvas),
    kickLeg: Texture.from(legCanvas),
    width: w,
    height: h,
    hipX: w * 0.475,
    hipY: h * 0.52,
  };
}

export async function loadGameAssets(): Promise<GameAssets> {
  const staticUrls = [STADIUM_BG_PATH, PENALTY_BG_PATH, SVG_SYMBOL_PATHS.MEDAL, SVG_SYMBOL_PATHS.SHIELD];

  const [loaded, striker, goalkeeper, trophy, ball, boots, gloves, jersey] = await Promise.all([
    Assets.load<Texture>(staticUrls),
    loadArticulatedStriker(STRIKER_HERO_PATH),
    loadChromaKeyTexture(GOALKEEPER_PATH),
    loadCircularMedallionSymbol(CUTOUT_SYMBOL_PATHS.TROPHY, '#f59e0b'),
    loadCircularMedallionSymbol(CUTOUT_SYMBOL_PATHS.BALL, '#38bdf8'),
    loadCircularMedallionSymbol(CUTOUT_SYMBOL_PATHS.BOOTS, '#e11d48'),
    loadCircularMedallionSymbol(CUTOUT_SYMBOL_PATHS.GLOVES, '#ea580c'),
    loadCircularMedallionSymbol(CUTOUT_SYMBOL_PATHS.JERSEY, '#2563eb'),
  ]);

  return {
    stadiumBg: requireTexture(loaded, STADIUM_BG_PATH),
    penaltyBg: requireTexture(loaded, PENALTY_BG_PATH),
    striker,
    goalkeeper,
    symbols: {
      TROPHY: trophy,
      BALL: ball,
      BOOTS: boots,
      GLOVES: gloves,
      JERSEY: jersey,
      MEDAL: requireTexture(loaded, SVG_SYMBOL_PATHS.MEDAL),
      SHIELD: requireTexture(loaded, SVG_SYMBOL_PATHS.SHIELD),
    },
  };
}
