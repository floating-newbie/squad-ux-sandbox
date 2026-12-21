import fs from 'node:fs';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createCanvas(width, height, bg = [248, 250, 252, 255]) {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = bg[0];
    buf[i * 4 + 1] = bg[1];
    buf[i * 4 + 2] = bg[2];
    buf[i * 4 + 3] = bg[3];
  }

  function fillRect(x, y, w, h, [r, g, b, a = 255]) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(width, Math.floor(x + w));
    const y1 = Math.min(height, Math.floor(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * width + px) * 4;
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
        buf[idx + 3] = a;
      }
    }
  }

  function strokeRect(x, y, w, h, color, thickness = 2) {
    fillRect(x, y, w, thickness, color);
    fillRect(x, y + h - thickness, w, thickness, color);
    fillRect(x, y, thickness, h, color);
    fillRect(x + w - thickness, y, thickness, h, color);
  }

  return { width, height, buf, fillRect, strokeRect };
}

export function generateSeedImage(variant, outPath) {
  const W = 1200;
  const H = 760;
  const c = createCanvas(W, H, [241, 245, 249, 255]);

  if (variant === 'home-renewal') {
    // Top nav
    c.fillRect(0, 0, W, 64, [255, 255, 255]);
    c.fillRect(0, 63, W, 1, [226, 232, 240]);
    c.fillRect(32, 20, 120, 24, [37, 99, 235]); // Logo
    c.fillRect(200, 24, 72, 16, [148, 163, 184]);
    c.fillRect(296, 24, 72, 16, [148, 163, 184]);
    c.fillRect(392, 24, 72, 16, [148, 163, 184]);
    c.fillRect(1040, 16, 128, 32, [37, 99, 235]); // CTA button

    // Hero banner
    c.fillRect(48, 96, W - 96, 220, [255, 255, 255]);
    c.strokeRect(48, 96, W - 96, 220, [226, 232, 240], 2);
    c.fillRect(88, 136, 420, 32, [15, 23, 42]);
    c.fillRect(88, 184, 520, 16, [100, 116, 139]);
    c.fillRect(88, 212, 440, 16, [100, 116, 139]);
    c.fillRect(88, 252, 160, 40, [37, 99, 235]);
    c.fillRect(264, 252, 140, 40, [226, 232, 240]);
    c.fillRect(720, 124, 380, 164, [219, 234, 254]);

    // 3 Feature Cards
    for (let i = 0; i < 3; i++) {
      const cx = 48 + i * 376;
      c.fillRect(cx, 348, 352, 220, [255, 255, 255]);
      c.strokeRect(cx, 348, 352, 220, [226, 232, 240], 2);
      c.fillRect(cx + 24, 376, 48, 48, [219, 234, 254]);
      c.fillRect(cx + 24, 444, 200, 22, [30, 41, 59]);
      c.fillRect(cx + 24, 480, 290, 14, [148, 163, 184]);
      c.fillRect(cx + 24, 504, 240, 14, [148, 163, 184]);
    }

    // Footer bar
    c.fillRect(48, 600, W - 96, 120, [255, 255, 255]);
    c.strokeRect(48, 600, W - 96, 120, [226, 232, 240], 2);
    c.fillRect(88, 640, 260, 20, [51, 65, 85]);
    c.fillRect(88, 672, 420, 14, [148, 163, 184]);
    c.fillRect(960, 640, 150, 40, [15, 23, 42]);
  } else if (variant === 'checkout-flow') {
    // Header
    c.fillRect(0, 0, W, 64, [255, 255, 255]);
    c.fillRect(0, 63, W, 1, [226, 232, 240]);
    c.fillRect(48, 20, 140, 24, [15, 23, 42]);
    // Step indicator
    c.fillRect(440, 24, 80, 16, [37, 99, 235]);
    c.fillRect(540, 24, 80, 16, [37, 99, 235]);
    c.fillRect(640, 24, 80, 16, [203, 213, 225]);

    // Left form panel
    c.fillRect(48, 96, 680, 610, [255, 255, 255]);
    c.strokeRect(48, 96, 680, 610, [226, 232, 240], 2);
    c.fillRect(80, 128, 220, 26, [15, 23, 42]);
    // Form fields
    for (let row = 0; row < 4; row++) {
      const fy = 184 + row * 92;
      c.fillRect(80, fy, 120, 14, [100, 116, 139]);
      c.fillRect(80, fy + 24, 616, 44, [248, 250, 252]);
      c.strokeRect(80, fy + 24, 616, 44, [203, 213, 225], 2);
    }
    // Payment method boxes
    c.fillRect(80, 568, 296, 96, [239, 246, 255]);
    c.strokeRect(80, 568, 296, 96, [37, 99, 235], 2);
    c.fillRect(400, 568, 296, 96, [248, 250, 252]);
    c.strokeRect(400, 568, 296, 96, [203, 213, 225], 2);

    // Right order summary
    c.fillRect(760, 96, 392, 460, [255, 255, 255]);
    c.strokeRect(760, 96, 392, 460, [226, 232, 240], 2);
    c.fillRect(792, 128, 180, 24, [15, 23, 42]);
    c.fillRect(792, 180, 328, 72, [248, 250, 252]);
    c.fillRect(792, 268, 328, 72, [248, 250, 252]);
    c.fillRect(792, 372, 328, 2, [226, 232, 240]);
    c.fillRect(792, 400, 140, 20, [51, 65, 85]);
    c.fillRect(1020, 400, 100, 24, [15, 23, 42]);
    c.fillRect(792, 468, 328, 52, [37, 99, 235]);
  } else {
    // Admin Dashboard
    // Sidebar
    c.fillRect(0, 0, 240, H, [15, 23, 42]);
    c.fillRect(28, 28, 140, 28, [37, 99, 235]);
    for (let i = 0; i < 6; i++) {
      c.fillRect(28, 96 + i * 52, 184, 24, i === 1 ? [51, 65, 85] : [30, 41, 59]);
    }

    // Main header
    c.fillRect(240, 0, W - 240, 64, [255, 255, 255]);
    c.fillRect(240, 63, W - 240, 1, [226, 232, 240]);
    c.fillRect(272, 20, 200, 24, [15, 23, 42]);
    c.fillRect(1030, 16, 130, 32, [37, 99, 235]);

    // KPI cards
    for (let i = 0; i < 4; i++) {
      const kx = 272 + i * 226;
      c.fillRect(kx, 96, 206, 112, [255, 255, 255]);
      c.strokeRect(kx, 96, 206, 112, [226, 232, 240], 2);
      c.fillRect(kx + 20, 120, 96, 14, [100, 116, 139]);
      c.fillRect(kx + 20, 152, 120, 28, [15, 23, 42]);
    }

    // Chart area
    c.fillRect(272, 236, 560, 280, [255, 255, 255]);
    c.strokeRect(272, 236, 560, 280, [226, 232, 240], 2);
    c.fillRect(300, 264, 160, 20, [15, 23, 42]);
    const heights = [90, 140, 110, 170, 150, 195, 165, 210];
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i];
      c.fillRect(310 + i * 62, 488 - h, 38, h, i === 5 ? [37, 99, 235] : [191, 219, 254]);
    }

    // Activity list
    c.fillRect(856, 236, 304, 280, [255, 255, 255]);
    c.strokeRect(856, 236, 304, 280, [226, 232, 240], 2);
    c.fillRect(880, 264, 140, 20, [15, 23, 42]);
    for (let i = 0; i < 4; i++) {
      c.fillRect(880, 310 + i * 48, 256, 32, [248, 250, 252]);
    }

    // Data table
    c.fillRect(272, 540, 888, 188, [255, 255, 255]);
    c.strokeRect(272, 540, 888, 188, [226, 232, 240], 2);
    c.fillRect(272, 540, 888, 44, [248, 250, 252]);
    for (let r = 0; r < 3; r++) {
      c.fillRect(296, 604 + r * 40, 840, 20, [241, 245, 249]);
    }
  }

  const png = encodePng(W, H, c.buf);
  fs.writeFileSync(outPath, png);
}
